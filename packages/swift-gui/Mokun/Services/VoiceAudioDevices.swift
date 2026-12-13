import AVFoundation
import CoreAudio
import Foundation

extension VoiceService {
    struct SpeechOutputDevice: Identifiable, Hashable, Sendable {
        let id: String
        let name: String
        let isSystemDefault: Bool
        let isVirtual: Bool
        let isBuiltIn: Bool
        var transport: AudioTransport = .other

        var menuLabel: String {
            isSystemDefault ? "\(name) (System Default)" : name
        }
    }

    struct DictationInputDevice: Identifiable, Hashable, Sendable {
        let id: String
        let name: String
        let isSystemDefault: Bool
        let isVirtual: Bool
        let isBuiltIn: Bool
        var transport: AudioTransport = .other

        var menuLabel: String {
            isSystemDefault ? "\(name) (System Default)" : name
        }
    }

    /// How a device is attached, from CoreAudio's transport type — a device fact that picks an icon
    /// in every language, unlike the device's display name.
    enum AudioTransport: Hashable, Sendable {
        case builtIn, usb, bluetooth, airPlay, display, continuity, virtual, other

        nonisolated init(coreAudioTransportType type: UInt32) {
            switch type {
            case kAudioDeviceTransportTypeBuiltIn: self = .builtIn
            case kAudioDeviceTransportTypeUSB: self = .usb
            case kAudioDeviceTransportTypeBluetooth, kAudioDeviceTransportTypeBluetoothLE: self = .bluetooth
            case kAudioDeviceTransportTypeAirPlay: self = .airPlay
            case kAudioDeviceTransportTypeHDMI, kAudioDeviceTransportTypeDisplayPort: self = .display
            case kAudioDeviceTransportTypeContinuityCaptureWired,
                 kAudioDeviceTransportTypeContinuityCaptureWireless: self = .continuity
            case kAudioDeviceTransportTypeVirtual, kAudioDeviceTransportTypeAggregate: self = .virtual
            default: self = .other
            }
        }
    }

    struct DictationLanguage: Identifiable, Hashable, Sendable {
        let id: String
        let name: String
    }

    nonisolated static func loadAvailableDictationLanguages() async -> [DictationLanguage] {
        let displayLocale = Locale.current
        return await SpeechRecognitionSession.supportedLanguages()
            .map { locale in
                DictationLanguage(
                    id: locale.identifier,
                    name: displayLocale.localizedString(forIdentifier: locale.identifier) ?? locale.identifier
                )
            }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    nonisolated static func dictationLanguageLabel(
        selection: String,
        languages: [DictationLanguage]
    ) -> String {
        if selection == dictationLanguageAuto {
            let identifier = Locale.preferredLanguages.first ?? "en-US"
            return String(localized: "Automatic: \(Locale.current.localizedString(forIdentifier: identifier) ?? identifier)")
        }
        return languages.first(where: { $0.id == selection })?.name ?? selection
    }

    nonisolated static func loadAvailableDictationInputDevices() async -> [DictationInputDevice] {
        await Task.detached(priority: .utility) {
            coreAudioInputDevices()
        }.value
    }

    nonisolated static func dictationInputRouteLabel(
        selection: String,
        devices: [DictationInputDevice]
    ) -> String {
        guard let resolved = resolvedDictationInputDevice(selection: selection, devices: devices) else {
            return String(localized: "Current macOS default")
        }
        return selection == dictationAudioDeviceAuto ? String(localized: "Automatic: \(resolved.name)") : resolved.name
    }

    nonisolated static func resolvedDictationInputDevice() -> DictationInputDevice? {
        let selection = UserDefaults.standard.string(forKey: MokunDefaultsKey.dictationAudioDeviceId)
            ?? dictationAudioDeviceAuto
        return resolvedDictationInputDevice(selection: selection, devices: coreAudioInputDevices())
    }

    nonisolated private static func resolvedDictationInputDevice(
        selection: String,
        devices: [DictationInputDevice]
    ) -> DictationInputDevice? {
        if selection == dictationAudioDeviceSystemDefault {
            return devices.first(where: \.isSystemDefault)
        }
        if selection != dictationAudioDeviceAuto {
            return devices.first(where: { $0.id == selection })
        }

        let systemDefault = devices.first(where: \.isSystemDefault)
        if let systemDefault, !systemDefault.isVirtual {
            return systemDefault
        }
        return devices.first(where: { !$0.isVirtual && $0.isBuiltIn })
            ?? devices.first(where: { !$0.isVirtual })
            ?? systemDefault
    }

    /// `element` 0 selects the device of a plain input unit. Voice processing binds the system
    /// default input when it is enabled and ignores an earlier choice; its microphone is set on
    /// the input element (1) after enabling it.
    nonisolated static func selectDictationInputDevice(
        _ device: DictationInputDevice,
        on inputNode: AVAudioInputNode,
        element: AudioUnitElement = 0
    ) -> OSStatus {
        guard let audioUnit = inputNode.audioUnit,
              var deviceID = AudioDeviceID(device.id) else {
            return kAudio_ParamError
        }
        return AudioUnitSetProperty(
            audioUnit,
            kAudioOutputUnitProperty_CurrentDevice,
            kAudioUnitScope_Global,
            element,
            &deviceID,
            UInt32(MemoryLayout<AudioDeviceID>.size)
        )
    }

    nonisolated private static func coreAudioInputDevices() -> [DictationInputDevice] {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDevices,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var dataSize: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(
            AudioObjectID(kAudioObjectSystemObject),
            &address,
            0,
            nil,
            &dataSize
        ) == noErr else {
            return []
        }

        let count = Int(dataSize) / MemoryLayout<AudioDeviceID>.size
        guard count > 0 else { return [] }
        var deviceIDs = Array(repeating: AudioDeviceID(0), count: count)
        guard AudioObjectGetPropertyData(
            AudioObjectID(kAudioObjectSystemObject),
            &address,
            0,
            nil,
            &dataSize,
            &deviceIDs
        ) == noErr else {
            return []
        }

        let defaultDeviceID = defaultInputDeviceID()
        return deviceIDs
            .compactMap { deviceID -> DictationInputDevice? in
                guard inputChannelCount(for: deviceID) > 0,
                      let name = audioDeviceName(for: deviceID) else {
                    return nil
                }
                let transportType = audioDeviceTransportType(for: deviceID)
                return DictationInputDevice(
                    id: String(deviceID),
                    name: name,
                    isSystemDefault: defaultDeviceID == deviceID,
                    isVirtual: transportType == kAudioDeviceTransportTypeVirtual,
                    isBuiltIn: transportType == kAudioDeviceTransportTypeBuiltIn,
                    transport: AudioTransport(coreAudioTransportType: transportType)
                )
            }
            .sorted { lhs, rhs in
                if lhs.isVirtual != rhs.isVirtual { return !lhs.isVirtual }
                if lhs.isBuiltIn != rhs.isBuiltIn { return lhs.isBuiltIn }
                if lhs.isSystemDefault != rhs.isSystemDefault { return lhs.isSystemDefault }
                return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
            }
    }

    nonisolated private static func inputChannelCount(for deviceID: AudioDeviceID) -> Int {
        channelCount(for: deviceID, scope: kAudioDevicePropertyScopeInput)
    }

    nonisolated static func loadAvailableSpeechOutputDevices() async -> [SpeechOutputDevice] {
        await Task.detached(priority: .utility) {
            availableSpeechOutputDevices()
        }.value
    }

    nonisolated static func readAloudRouteLabel(selection: String, devices: [SpeechOutputDevice]) -> String {
        let resolved = resolvedReadAloudAudioDevice(selection: selection, devices: devices)
        if selection == readAloudAudioDeviceSystemDefault {
            return String(localized: "System default")
        }
        if let resolved {
            return selection == readAloudAudioDeviceAuto ? String(localized: "Current macOS default: \(resolved.name)") : resolved.name
        }
        return String(localized: "System default")
    }

    nonisolated static func resolvedReadAloudAudioDevice() -> SpeechOutputDevice? {
        let selection = UserDefaults.standard.string(forKey: MokunDefaultsKey.readAloudAudioDeviceId) ?? readAloudAudioDeviceAuto
        return resolvedReadAloudAudioDevice(selection: selection, devices: availableSpeechOutputDevices())
    }

    nonisolated private static func resolvedReadAloudAudioDevice(
        selection: String,
        devices: [SpeechOutputDevice]
    ) -> SpeechOutputDevice? {
        if selection == readAloudAudioDeviceSystemDefault {
            return nil
        }
        if selection != readAloudAudioDeviceAuto,
           let selected = devices.first(where: { $0.id == selection }) {
            return selected
        }
        // A stored device that is no longer listed (unplugged) falls through to the default.

        if let defaultDevice = devices.first(where: \.isSystemDefault) {
            return defaultDevice
        }
        return devices.first(where: { !$0.isVirtual && $0.isBuiltIn })
            ?? devices.first(where: { !$0.isVirtual })
            ?? devices.first
    }

    nonisolated private static func availableSpeechOutputDevices() -> [SpeechOutputDevice] {
        coreAudioOutputDevices()
    }

    nonisolated private static func coreAudioOutputDevices() -> [SpeechOutputDevice] {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDevices,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var dataSize: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(
            AudioObjectID(kAudioObjectSystemObject),
            &address,
            0,
            nil,
            &dataSize
        ) == noErr else {
            return []
        }

        let count = Int(dataSize) / MemoryLayout<AudioDeviceID>.size
        guard count > 0 else { return [] }

        var deviceIDs = Array(repeating: AudioDeviceID(0), count: count)
        guard AudioObjectGetPropertyData(
            AudioObjectID(kAudioObjectSystemObject),
            &address,
            0,
            nil,
            &dataSize,
            &deviceIDs
        ) == noErr else {
            return []
        }

        let defaultDeviceID = defaultOutputDeviceID()
        return deviceIDs
            .compactMap { deviceID -> SpeechOutputDevice? in
                guard outputChannelCount(for: deviceID) > 0,
                      let name = audioDeviceName(for: deviceID) else {
                    return nil
                }
                let transportType = audioDeviceTransportType(for: deviceID)
                return SpeechOutputDevice(
                    id: audioDeviceUID(for: deviceID) ?? String(deviceID),
                    name: name,
                    isSystemDefault: defaultDeviceID == deviceID,
                    isVirtual: transportType == kAudioDeviceTransportTypeVirtual,
                    isBuiltIn: transportType == kAudioDeviceTransportTypeBuiltIn,
                    transport: AudioTransport(coreAudioTransportType: transportType)
                )
            }
            .sorted { lhs, rhs in
                if lhs.isSystemDefault != rhs.isSystemDefault {
                    return lhs.isSystemDefault
                }
                if lhs.isBuiltIn != rhs.isBuiltIn {
                    return lhs.isBuiltIn
                }
                if lhs.isVirtual != rhs.isVirtual {
                    return !lhs.isVirtual
                }
                return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
            }
    }

    nonisolated private static func outputChannelCount(for deviceID: AudioDeviceID) -> Int {
        channelCount(for: deviceID, scope: kAudioDevicePropertyScopeOutput)
    }

    nonisolated private static func channelCount(
        for deviceID: AudioDeviceID,
        scope: AudioObjectPropertyScope
    ) -> Int {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyStreamConfiguration,
            mScope: scope,
            mElement: kAudioObjectPropertyElementMain
        )
        var dataSize: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(deviceID, &address, 0, nil, &dataSize) == noErr,
              dataSize > 0 else {
            return 0
        }

        let rawPointer = UnsafeMutableRawPointer.allocate(
            byteCount: Int(dataSize),
            alignment: MemoryLayout<AudioBufferList>.alignment
        )
        defer { rawPointer.deallocate() }

        guard AudioObjectGetPropertyData(deviceID, &address, 0, nil, &dataSize, rawPointer) == noErr else {
            return 0
        }

        let bufferList = UnsafeMutableAudioBufferListPointer(
            rawPointer.assumingMemoryBound(to: AudioBufferList.self)
        )
        return bufferList.reduce(0) { $0 + Int($1.mNumberChannels) }
    }

    /// The device's persistent identifier: unlike the numeric id it survives a restart or re-plug.
    nonisolated private static func audioDeviceUID(for deviceID: AudioDeviceID) -> String? {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyDeviceUID,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var uid: Unmanaged<CFString>?
        var dataSize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        let status = AudioObjectGetPropertyData(deviceID, &address, 0, nil, &dataSize, &uid)
        guard status == noErr, let uid else { return nil }
        return String(uid.takeUnretainedValue())
    }

    /// The persistent UID of `device`, or of the system default input when `device` is nil.
    nonisolated static func dictationInputUID(of device: DictationInputDevice?) -> String? {
        if let device { return AudioDeviceID(device.id).flatMap(audioDeviceUID(for:)) }
        return defaultInputDeviceID().flatMap(audioDeviceUID(for:))
    }

    /// The numeric CoreAudio id for a stored device UID; nil when that device is not connected.
    nonisolated static func audioDeviceID(forUID uid: String) -> AudioDeviceID? {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyTranslateUIDToDevice,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var cfUID = uid as CFString
        var deviceID = AudioDeviceID(0)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        let status = withUnsafeMutablePointer(to: &cfUID) { pointer in
            AudioObjectGetPropertyData(
                AudioObjectID(kAudioObjectSystemObject), &address,
                UInt32(MemoryLayout<CFString>.size), pointer, &size, &deviceID
            )
        }
        return status == noErr && deviceID != 0 ? deviceID : nil
    }

    nonisolated private static func audioDeviceName(for deviceID: AudioDeviceID) -> String? {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioObjectPropertyName,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var name: Unmanaged<CFString>?
        var dataSize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        let status = AudioObjectGetPropertyData(deviceID, &address, 0, nil, &dataSize, &name)
        guard status == noErr, let name else { return nil }
        return String(name.takeUnretainedValue())
    }

    nonisolated private static func defaultOutputDeviceID() -> AudioDeviceID? {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDefaultOutputDevice,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var deviceID = AudioDeviceID(0)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        let status = AudioObjectGetPropertyData(
            AudioObjectID(kAudioObjectSystemObject),
            &address,
            0,
            nil,
            &size,
            &deviceID
        )
        return status == noErr && deviceID != 0 ? deviceID : nil
    }

    nonisolated private static func defaultInputDeviceID() -> AudioDeviceID? {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDefaultInputDevice,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var deviceID = AudioDeviceID(0)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        let status = AudioObjectGetPropertyData(
            AudioObjectID(kAudioObjectSystemObject),
            &address,
            0,
            nil,
            &size,
            &deviceID
        )
        return status == noErr && deviceID != 0 ? deviceID : nil
    }

    nonisolated private static func audioDeviceTransportType(for deviceID: AudioDeviceID) -> UInt32 {
        guard deviceID != 0 else { return 0 }
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyTransportType,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var transportType: UInt32 = 0
        var size = UInt32(MemoryLayout<UInt32>.size)
        let status = AudioObjectGetPropertyData(deviceID, &address, 0, nil, &size, &transportType)
        return status == noErr ? transportType : 0
    }



    /// Where talk mode's answer plays, as facts: the device's transport, whether it is the built-in
    /// output's headphone jack, and its UID. Explicit read-aloud device first, else the system default.
    struct TalkOutputRoute: Equatable, Sendable {
        let uid: String?
        let transport: AudioTransport
        let isHeadphoneJack: Bool
    }

    nonisolated static func talkOutputRoute() -> TalkOutputRoute {
        let explicit = resolvedReadAloudAudioDevice().flatMap { audioDeviceID(forUID: $0.id) }
        guard let deviceID = explicit ?? defaultOutputDeviceID() else {
            return TalkOutputRoute(uid: nil, transport: .other, isHeadphoneJack: false)
        }
        let transport = AudioTransport(coreAudioTransportType: audioDeviceTransportType(for: deviceID))
        return TalkOutputRoute(
            uid: audioDeviceUID(for: deviceID),
            transport: transport,
            isHeadphoneJack: transport == .builtIn && outputDataSource(of: deviceID) == Self.headphoneDataSource
        )
    }

    /// CoreAudio's four-character code for the headphone port ('hdpn').
    nonisolated private static let headphoneDataSource: UInt32 = 0x6864_706E

    nonisolated private static func outputDataSource(of deviceID: AudioDeviceID) -> UInt32? {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyDataSource,
            mScope: kAudioObjectPropertyScopeOutput,
            mElement: kAudioObjectPropertyElementMain
        )
        var source: UInt32 = 0
        var size = UInt32(MemoryLayout<UInt32>.size)
        let status = AudioObjectGetPropertyData(deviceID, &address, 0, nil, &size, &source)
        return status == noErr ? source : nil
    }
}
