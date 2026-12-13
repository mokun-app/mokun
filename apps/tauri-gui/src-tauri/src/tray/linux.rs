//! Linux session-bus side of the tray: StatusNotifier host detection and its
//! change signals, the `org.freedesktop.appearance` colour scheme, and the
//! XDG Background portal (keeps GNOME / elementary listing the app, and is the
//! autostart path under Flatpak). Everything is best effort: a missing bus or
//! portal is "no host" / "no answer", never an error that stops the app.

use std::collections::HashMap;
use std::sync::Arc;

use zbus::blocking::{fdo::DBusProxy, Connection, MessageIterator, Proxy};
use zbus::zvariant::Value;
use zbus::{message::Type, MatchRule};

use super::host::{SniBus, WATCHER_NAME};
use super::policy::{portal_answer, PortalAnswer};

const PORTAL_NAME: &str = "org.freedesktop.portal.Desktop";
const PORTAL_PATH: &str = "/org/freedesktop/portal/desktop";
const SETTINGS_INTERFACE: &str = "org.freedesktop.portal.Settings";
const BACKGROUND_INTERFACE: &str = "org.freedesktop.portal.Background";
const REQUEST_INTERFACE: &str = "org.freedesktop.portal.Request";
const APPEARANCE_NAMESPACE: &str = "org.freedesktop.appearance";
const COLOR_SCHEME_KEY: &str = "color-scheme";
/// How long the portal's permission prompt may stay open before the answer is given up on.
/// @provenance design A person reads and decides; two minutes covers a distracted one.
const PORTAL_RESPONSE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(120);

/// Running inside a Flatpak sandbox (autostart then goes through the portal).
pub fn in_flatpak() -> bool {
    std::path::Path::new("/.flatpak-info").exists()
}

pub struct SessionBus {
    connection: Connection,
}

impl SessionBus {
    pub fn connect() -> Result<Self, String> {
        Connection::session()
            .map(|connection| Self { connection })
            .map_err(|error| error.to_string())
    }

    fn portal(&self, interface: &'static str) -> Result<Proxy<'static>, String> {
        Proxy::new(&self.connection, PORTAL_NAME, PORTAL_PATH, interface)
            .map_err(|error| error.to_string())
    }

    /// `color-scheme`: 0 no preference, 1 dark, 2 light; `None` without a portal.
    pub fn color_scheme(&self) -> Option<u32> {
        let settings = self.portal(SETTINGS_INTERFACE).ok()?;
        let value: zbus::zvariant::OwnedValue = settings
            .call("ReadOne", &(APPEARANCE_NAMESPACE, COLOR_SCHEME_KEY))
            .or_else(|_| settings.call("Read", &(APPEARANCE_NAMESPACE, COLOR_SCHEME_KEY)))
            .ok()?;
        scheme_from_value(&value)
    }

    /// `RequestBackground`; `autostart` (when given) sets the portal's
    /// launch-at-login flag, `None` leaves it untouched; `commandline` is what
    /// the portal starts at login (without it the portal uses the desktop
    /// file, which has no `--background`). Waits for the portal's `Response`
    /// signal and returns what it granted, so a "no" is never taken for a yes.
    pub fn request_background(
        &self,
        reason: &str,
        autostart: Option<bool>,
        commandline: Option<Vec<String>>,
    ) -> Result<PortalAnswer, String> {
        let background = self.portal(BACKGROUND_INTERFACE)?;
        let token = format!(
            "mokun{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|elapsed| elapsed.as_nanos())
                .unwrap_or_default()
        );
        let sender = self
            .connection
            .unique_name()
            .map(|name| name.as_str().trim_start_matches(':').replace('.', "_"))
            .ok_or_else(|| "the session bus gave this process no name".to_owned())?;
        let request_path = format!("/org/freedesktop/portal/desktop/request/{sender}/{token}");
        // Listen before the call: the portal may answer at once.
        let rule = MatchRule::builder()
            .msg_type(Type::Signal)
            .interface(REQUEST_INTERFACE)
            .and_then(|b| b.member("Response"))
            .and_then(|b| b.path(request_path.as_str()))
            .map(|b| b.build())
            .map_err(|error| error.to_string())?;
        let mut responses = MessageIterator::for_match_rule(rule, &self.connection, Some(4))
            .map_err(|error| error.to_string())?;
        let mut options: HashMap<&str, Value<'_>> = HashMap::new();
        options.insert("handle_token", Value::from(token.as_str()));
        options.insert("reason", Value::from(reason));
        if let Some(autostart) = autostart {
            options.insert("autostart", Value::from(autostart));
        }
        if let Some(commandline) = commandline {
            options.insert("commandline", Value::from(commandline));
        }
        background
            .call_method("RequestBackground", &("", options))
            .map_err(|error| error.to_string())?;
        let (sender_done, answer) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = sender_done.send(responses.next());
        });
        let message = match answer.recv_timeout(PORTAL_RESPONSE_TIMEOUT) {
            Ok(message) => message,
            Err(_) => {
                // Closing the socket ends the waiting iterator, so its thread does not outlive
                // this request.
                let _ = self.connection.clone().close();
                return Err("the Background portal did not answer".to_owned());
            }
        }
        .ok_or_else(|| "the Background portal closed without an answer".to_owned())?
        .map_err(|error| error.to_string())?;
        let (response, results): (u32, HashMap<String, zbus::zvariant::OwnedValue>) = message
            .body()
            .deserialize()
            .map_err(|error| error.to_string())?;
        let flag = |key: &str| {
            results
                .get(key)
                .and_then(|value| value.downcast_ref::<bool>().ok())
        };
        Ok(portal_answer(
            response,
            flag("background"),
            flag("autostart"),
        ))
    }

    /// Calls `on_change` for every bus event that can change the host answer
    /// or the colour scheme: watcher (re)appearing, host (un)registering, and
    /// a portal setting changing. One thread per match rule.
    pub fn watch(&self, on_change: Arc<dyn Fn() + Send + Sync>) {
        for rule in watch_rules() {
            let Ok(messages) = MessageIterator::for_match_rule(rule, &self.connection, Some(16))
            else {
                continue;
            };
            let on_change = Arc::clone(&on_change);
            std::thread::spawn(move || {
                for _message in messages {
                    on_change();
                }
            });
        }
    }
}

fn watch_rules() -> Vec<MatchRule<'static>> {
    let owner_changed = MatchRule::builder()
        .msg_type(Type::Signal)
        .sender("org.freedesktop.DBus")
        .and_then(|b| b.interface("org.freedesktop.DBus"))
        .and_then(|b| b.member("NameOwnerChanged"))
        .and_then(|b| b.add_arg(WATCHER_NAME))
        .map(|b| b.build());
    // Only the watcher's own signals: any client may emit on the same interface name.
    let host_changed = MatchRule::builder()
        .msg_type(Type::Signal)
        .sender(WATCHER_NAME)
        .and_then(|b| b.interface(WATCHER_NAME))
        .map(|b| b.build());
    // Only the colour scheme from the portal: every other setting (fonts, accent, ...) changes
    // often and does not move the tray.
    let setting_changed = MatchRule::builder()
        .msg_type(Type::Signal)
        .sender(PORTAL_NAME)
        .and_then(|b| b.interface(SETTINGS_INTERFACE))
        .and_then(|b| b.member("SettingChanged"))
        .and_then(|b| b.add_arg(APPEARANCE_NAMESPACE))
        .and_then(|b| b.add_arg(COLOR_SCHEME_KEY))
        .map(|b| b.build());
    [owner_changed, host_changed, setting_changed]
        .into_iter()
        .filter_map(Result::ok)
        .collect()
}

impl SniBus for SessionBus {
    fn watcher_has_owner(&self) -> Result<bool, String> {
        let dbus = DBusProxy::new(&self.connection).map_err(|error| error.to_string())?;
        let name = WATCHER_NAME
            .try_into()
            .map_err(|error: zbus::names::Error| error.to_string())?;
        dbus.name_has_owner(name).map_err(|error| error.to_string())
    }

    fn host_registered(&self) -> Result<bool, String> {
        Proxy::new(
            &self.connection,
            WATCHER_NAME,
            "/StatusNotifierWatcher",
            WATCHER_NAME,
        )
        .and_then(|watcher| watcher.get_property::<bool>("IsStatusNotifierHostRegistered"))
        .map_err(|error| error.to_string())
    }
}

/// The portal wraps the `u32` in one (`ReadOne`) or two (`Read`) variants.
fn scheme_from_value(value: &Value<'_>) -> Option<u32> {
    match value {
        Value::Value(inner) => scheme_from_value(inner),
        Value::U32(scheme) => Some(*scheme),
        _ => None,
    }
}
