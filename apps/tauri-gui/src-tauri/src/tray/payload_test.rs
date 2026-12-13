use super::payload::*;

fn payload(items: Vec<TrayMenuItem>) -> TrayPayload {
    TrayPayload {
        keep_alive: true,
        attention: false,
        paused: false,
        tooltip: "t".repeat(500),
        open_label: "Open".into(),
        quit_label: "Quit".into(),
        items,
        background_reason: "r".into(),
        fallback_notice: TrayNotice {
            title: "a".into(),
            body: "b".into(),
        },
    }
}

#[test]
fn payload_deserializes_from_the_webview_shape() {
    let json = r#"{"keepAlive":true,"attention":true,"tooltip":"Mokun","openLabel":"Open","quitLabel":"Quit",
      "items":[{"kind":"header","text":"Waiting"},{"kind":"item","id":"a1","text":"Open chat"},{"kind":"separator"},
      {"kind":"submenu","text":"Agent","children":[{"kind":"item","id":"run:1","text":"Run now"}]}],
      "backgroundReason":"why","fallbackNotice":{"title":"T","body":"B"}}"#;
    let parsed: TrayPayload = serde_json::from_str(json).expect("parses");
    assert!(parsed.keep_alive && parsed.attention);
    assert!(!parsed.paused, "an older webview sends no pause flag");
    assert_eq!(parsed.items.len(), 4);
}

#[test]
fn a_paused_payload_keeps_the_app_alive_without_keep_alive() {
    let mut paused = payload(Vec::new());
    paused.keep_alive = false;
    assert!(!paused.stays_alive());
    paused.paused = true;
    assert!(paused.stays_alive());
}

#[test]
fn bounded_limits_items_children_and_text() {
    let many = (0..100)
        .map(|n| TrayMenuItem::Item {
            id: format!("i{n}"),
            text: "x".repeat(400),
        })
        .collect();
    let bounded = payload(many).bounded();
    assert_eq!(bounded.items.len(), 40);
    assert_eq!(bounded.tooltip.chars().count(), 120);
    let TrayMenuItem::Item { text, .. } = &bounded.items[0] else {
        panic!("item expected");
    };
    assert_eq!(text.chars().count(), 120);

    let children = (0..20)
        .map(|n| TrayMenuItem::Item {
            id: format!("c{n}"),
            text: "c".into(),
        })
        .collect();
    let nested = payload(vec![TrayMenuItem::Submenu {
        text: "s".into(),
        children,
    }])
    .bounded();
    let TrayMenuItem::Submenu { children, .. } = &nested.items[0] else {
        panic!("submenu expected");
    };
    assert_eq!(children.len(), 8);
}

#[test]
fn bounded_keeps_an_id_that_names_a_project_and_an_agent_whole() {
    let id = format!("agent-run:{}:{}", "p".repeat(200), "a".repeat(64));
    let bounded = payload(vec![TrayMenuItem::Item {
        id: id.clone(),
        text: "Run now".into(),
    }])
    .bounded();
    assert_eq!(
        bounded.items,
        vec![TrayMenuItem::Item {
            id,
            text: "Run now".into()
        }]
    );
}
