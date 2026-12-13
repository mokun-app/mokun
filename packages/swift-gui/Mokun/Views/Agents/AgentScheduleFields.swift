// Agents/AgentScheduleFields.swift
// The schedule half of the trigger sheet: repeat interval, time, weekdays, a
// single date and time ("Once") and a cron expression with live validation and
// the next three runs. Layout only; the runtime validates and words the trigger (AgentTriggerPreviewModel).

import AppKit
import SwiftUI

struct AgentScheduleFields: View {
    @Binding var form: AgentTriggerDraft
    let preview: AgentTriggerPreviewModel

    var body: some View {
        Group {
            settingsPickerRow(
                String(localized: "Interval"),
                selection: $form.every,
                options: [
                    SettingsSegmentOption(value: AgentScheduleEvery.hour, label: String(localized: "Hour")),
                    SettingsSegmentOption(value: .day, label: String(localized: "Day")),
                    SettingsSegmentOption(value: .weekday, label: String(localized: "Weekday")),
                    SettingsSegmentOption(value: .week, label: String(localized: "Week")),
                    SettingsSegmentOption(value: .once, label: String(localized: "Once")),
                    SettingsSegmentOption(value: .cron, label: String(localized: "Custom (cron)"))
                ]
            )
            switch form.every {
            case .once: onceFields
            case .cron: cronFields
            default: clockFields
            }
        }
    }

    // MARK: Repeating

    @ViewBuilder
    private var clockFields: some View {
        if form.every == .hour {
            settingsStepperRow(String(localized: "Hours between runs"), value: $form.hours, range: 1...23)
        }
        SettingsRow(
            title: form.every == .hour ? String(localized: "Starting at") : String(localized: "At"),
            detail: String(localized: "Your local time.")
        ) {
            AgentDateField(date: timeBinding, elements: .hourMinute, minimum: nil)
                .fixedSize()
                .mokunControlFieldChrome()
        }
        if form.every == .week {
            SettingsRow(title: String(localized: "On")) {
                HStack(spacing: 4) {
                    ForEach(AgentWeekday.allCases, id: \.self) { day in
                        dayChip(day)
                    }
                }
            }
        }
    }

    private func dayChip(_ day: AgentWeekday) -> some View {
        let isOn = form.days.contains(day)
        let name = Calendar.current.shortWeekdaySymbols[day.calendarIndex]
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        return Button {
            if isOn { form.days.remove(day) } else { form.days.insert(day) }
        } label: {
            Text(name)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(isOn ? MokunTheme.accent : MokunTheme.inkSecondary)
                .lineLimit(1)
                .frame(width: MokunControlSize.row, height: MokunControlSize.compactIcon)
                .background(shape.fill(isOn ? MokunTheme.accent.opacity(MokunOpacity.tint) : MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
                .overlay(shape.stroke(isOn ? MokunTheme.accentFill.opacity(MokunOpacity.faint) : MokunTheme.borderSoft, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Calendar.current.weekdaySymbols[day.calendarIndex])
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    /// The form keeps hour and minute; the picker wants a date on any day.
    private var timeBinding: Binding<Date> {
        Binding(
            get: {
                Calendar.current.date(bySettingHour: form.hour, minute: form.minute, second: 0, of: Date()) ?? Date()
            },
            set: { date in
                let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
                form.hour = parts.hour ?? form.hour
                form.minute = parts.minute ?? form.minute
            }
        )
    }

    // MARK: Once

    @ViewBuilder
    private var onceFields: some View {
        SettingsRow(
            title: String(localized: "Date and time"),
            detail: form.onceDate > Date() ? String(localized: "Your local time. Runs one time, then shows as done.") : String(localized: "This time has passed. Choose a later one.")
        ) {
            AgentDateField(date: $form.onceDate, elements: [.yearMonthDay, .hourMinute], minimum: Date())
                .fixedSize()
                .mokunControlFieldChrome()
        }
    }

    // MARK: Cron

    @ViewBuilder
    private var cronFields: some View {
        SettingsRow(
            title: String(localized: "Expression"),
            detail: String(localized: "Minute, hour, day of month, month, day of week. Your local time.")
        ) {
            TextField("", text: $form.cron, prompt: Text(verbatim: "0 9 * * 1-5"))
                .mokunTextFieldChrome(monospaced: true)
                .frame(width: SettingsMetrics.fieldWidth)
                .accessibilityLabel("Cron expression")
        }
        cronPreview
    }

    @ViewBuilder
    private var cronPreview: some View {
        switch preview.state {
        case .none, .checking:
            EmptyView()
        case .invalid(let message):
            Label {
                Text(message)
            } icon: {
                MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.inline, weight: .semibold)
                    .accessibilityHidden(true)
            }
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.danger)
            .fixedSize(horizontal: false, vertical: true)
        case .valid(let summary, let next):
            VStack(alignment: .leading, spacing: 4) {
                Text(summary)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                if !next.isEmpty {
                    Text("Next runs")
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                    ForEach(next, id: \.self) { run in
                        Text(AgentTriggerFormat.nextRunText(run) ?? run)
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                }
            }
        }
    }
}


/// The system date and time field without its own bezel or stepper, so Mokun's field chrome
/// is the only frame; the system keeps the locale's 12/24-hour and date order.
struct AgentDateField: NSViewRepresentable {
    @Binding var date: Date
    let elements: NSDatePicker.ElementFlags
    let minimum: Date?

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSDatePicker {
        let picker = NSDatePicker()
        picker.datePickerStyle = .textField
        picker.datePickerElements = elements
        picker.isBordered = false
        picker.drawsBackground = false
        picker.font = NSFont.monospacedDigitSystemFont(ofSize: MokunType.body, weight: .regular)
        picker.textColor = NSColor(MokunTheme.ink)
        picker.target = context.coordinator
        picker.action = #selector(Coordinator.changed(_:))
        return picker
    }

    func updateNSView(_ picker: NSDatePicker, context: Context) {
        context.coordinator.parent = self
        picker.minDate = minimum
        if picker.dateValue != date { picker.dateValue = date }
    }

    @MainActor final class Coordinator: NSObject {
        var parent: AgentDateField
        init(_ parent: AgentDateField) { self.parent = parent }
        @objc func changed(_ sender: NSDatePicker) { parent.date = sender.dateValue }
    }
}
