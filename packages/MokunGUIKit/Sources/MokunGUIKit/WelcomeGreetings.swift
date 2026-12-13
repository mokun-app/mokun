import Foundation

/// The welcome greeting pools of Mac and Companion: which line an empty chat or start page draws for a
/// weekday and hour. Which lines speak a coder's language is pinned to `contracts/welcome-greetings.json`
/// by a test; Tauri keeps the same pools as catalog keys `welcome.greetings.<pool>.g<n>`.
public enum WelcomeGreetings {
    /// The surface a greeting is drawn for; nil is a start page, which shows the coder's lines once the
    /// person has opened a Code folder.
    public enum Surface: Equatable, Sendable { case chat, code }

    /// The pools a greeting is drawn from; the raw value is the key in `contracts/welcome-greetings.json`.
    public enum Pool: String, CaseIterable, Sendable {
        case earlyMorning, morning, midday, afternoon, evening, lateNight, deepNight
        case monday, friday, saturday, sunday

        public var lines: [String] {
            switch self {
            case .earlyMorning: return WelcomeGreetings.earlyMorning
            case .morning: return WelcomeGreetings.morning
            case .midday: return WelcomeGreetings.midday
            case .afternoon: return WelcomeGreetings.afternoon
            case .evening: return WelcomeGreetings.evening
            case .lateNight: return WelcomeGreetings.lateNight
            case .deepNight: return WelcomeGreetings.deepNight
            case .monday: return WelcomeGreetings.monday
            case .friday: return WelcomeGreetings.friday
            case .saturday: return WelcomeGreetings.saturday
            case .sunday: return WelcomeGreetings.sunday
            }
        }

        /// 1-based positions of the lines that speak a coder's language: a Chat greeting never draws them.
        /// Mirrors `contracts/welcome-greetings.json` (pinned by a test).
        public var codeOnly: Set<Int> {
            switch self {
            case .earlyMorning: return [1, 9, 10]
            case .morning: return [4, 5, 7]
            case .midday: return [2]
            case .afternoon: return [3, 4, 8]
            case .evening: return [4, 9, 10]
            case .lateNight: return [2, 8, 9]
            case .deepNight: return [2, 4, 5]
            case .monday: return [6]
            case .friday: return [1, 3, 5]
            case .saturday: return [1, 6]
            case .sunday: return [4, 7]
            }
        }
    }

    /// One line of a pool and where it sits in it.
    public struct Line: Equatable, Sendable {
        public let pool: Pool
        public let number: Int
        public let text: String
    }

    /// What `pick` may draw at this weekday (`Calendar` numbering, 1 = Sunday) and hour: the day's own pool, if it
    /// has one, and the hour's. The coder's lines go to the Code surface always, to a start page (`surface` nil)
    /// once `usesCode`, and never to the Chat surface.
    public static func candidates(weekday: Int, hour: Int, surface: Surface? = nil, usesCode: Bool = false) -> [Line] {
        let pools = [dayPool(weekday: weekday), timeOfDay(hour: hour)].compactMap { $0 }
        let drawsCodeLines = surface == .code || (surface == nil && usesCode)
        return pools.flatMap { pool in
            pool.lines.enumerated().compactMap { index, text -> Line? in
                let number = index + 1
                if !drawsCodeLines, pool.codeOnly.contains(number) { return nil }
                return Line(pool: pool, number: number, text: text)
            }
        }
    }

    public static func pick(
        surface: Surface? = nil, usesCode: Bool = false, now: Date = Date(),
        calendar: Calendar = .current
    ) -> String {
        let lines = candidates(
            weekday: calendar.component(.weekday, from: now), hour: calendar.component(.hour, from: now),
            surface: surface, usesCode: usesCode
        )
        return lines.randomElement()?.text ?? ""
    }

    static func dayPool(weekday: Int) -> Pool? {
        switch weekday {
        case 1: return .sunday
        case 2: return .monday
        case 6: return .friday
        case 7: return .saturday
        default: return nil
        }
    }

    static func timeOfDay(hour: Int) -> Pool {
        switch hour {
        case 5...8: return .earlyMorning
        case 9...11: return .morning
        case 12...14: return .midday
        case 15...17: return .afternoon
        case 18...20: return .evening
        case 21...23: return .lateNight
        default: return .deepNight
        }
    }

    // MARK: - Time of Day

    private static let earlyMorning = [
        String(localized: "The early bird gets the best code.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Coffee first, then magic.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Dawn patrol — let's build something quiet and good.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Before the inbox fills up, we create.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Fresh morning, fresh ideas.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "You're up early. Let's make it count.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The world is still sleeping. Perfect focus time.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Morning clarity is a superpower.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Rise, stretch, ship.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Nothing like a sunrise commit.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "A calm start to a fresh day.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "First light, first idea.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Take a breath. The day is yours.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let morning = [
        String(localized: "Good morning! What shall we build today?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The day is young and full of possibility.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Morning momentum — let's ride it.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Clear skies, clear mind, clear code.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "New day, new features to dream up.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Let's make today productive and fun.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Top of the morning to you and your codebase.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Morning! Time to turn ideas into reality.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The sun is up, and so are we.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "A fresh start awaits.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Plenty of day ahead. Where shall we begin?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Fresh coffee, fresh page.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Let's turn today's to-do list into done.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let midday = [
        String(localized: "Midday momentum check — still going strong?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Lunchtime energy. Let's keep shipping.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Noon already? Time moves fast when you're building.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Half the day done, infinite potential left.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Peak daylight, peak productivity.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Midday is for the big swings.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Let's power through the afternoon together.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Post-lunch? Let's channel that energy.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The sun is high and so is morale.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Perfect time for a deep-focus session.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Halfway through the day — how's it going?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "A good moment to tackle the tricky part.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Take a breather, then pick it back up.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let afternoon = [
        String(localized: "Afternoon vibes. Let's finish something great.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The afternoon stretch — your second wind awaits.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Golden hour for golden code.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Still daylight, still time to ship.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Afternoon check-in — how can I help?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Let's make the most of these hours.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The afternoon is secretly the most creative time.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Winding down? Or winding up for a sprint?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Tea time and type time.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Late afternoon magic incoming.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The afternoon is a good time to finish what you started.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "One thing at a time. What's next?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Still plenty of time to get something done.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let evening = [
        String(localized: "Good evening! Winding down or warming up?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Evening session unlocked.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The quiet hours are the best for creating.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Sunset coding — there's something poetic about it.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Evening mode: cozy and productive.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The day is settling, but ideas never sleep.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Let's squeeze one more great thing out of today.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Evening. When side projects come alive.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Candles lit, editor open, let's go.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The best features are written after dinner.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "A quiet evening is a good time for good ideas.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The day's work is done. Anything left to explore?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Settle in — we have all evening.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let lateNight = [
        String(localized: "Night owl mode activated.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Late night? The code doesn't judge.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Burning the midnight oil with style.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "When the world sleeps, builders dream awake.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Night shift energy — quiet and powerful.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The stars are out. So is your creativity.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Late nights build great things.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Ssh. It's just us and the compiler now.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Nocturnal coding is an art form.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The moon approves of your dedication.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Quiet hours, clear head.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Still up? Let's make it a good one.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The house is quiet. Let's use it well.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let deepNight = [
        String(localized: "It's very late. You sure? Let's go then.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The deepest hours make the boldest code.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Deep in the night? Legends are built at this hour.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Everyone else is dreaming. You're doing.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The night is darkest before the deploy.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "No distractions, no meetings, just flow.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Up this late? Must be important. Let's nail it.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Late-late night. I'm here for it.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The small hours are all yours.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Can't sleep? Let's put the time to use.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Quiet, dark and focused.", bundle: .module, comment: "Welcome greeting"),
    ]

    // MARK: - Day of Week

    private static let monday = [
        String(localized: "Monday! Fresh slate, fresh energy.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "New week, new wins to chase.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Monday doesn't stand a chance against us.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The week starts now. Let's set the tone.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Monday motivation: you showed up. That's half the battle.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "First day of the week — first commit of many.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Mondays are for bold beginnings.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Let's make this Monday feel like a Friday.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "A new week, a clean page.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Start small, finish strong.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let friday = [
        String(localized: "Friday! Ship it and enjoy the weekend.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "TGIF — one last push before rest.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Friday mode: ship fast, break nothing.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Almost weekend. Let's end on a high note.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Friday deploys? Brave. I respect it.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "End the week with a flourish.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Friday feeling: optimistic and caffeinated.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Wrap it up beautifully — you've earned the weekend.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The week is almost done — what's left?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Finish what matters, then enjoy your weekend.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let saturday = [
        String(localized: "Saturday coding? You must really love this.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Weekend project time — the fun kind.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Saturday vibes: no deadlines, just passion.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "The weekend belongs to side projects.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Casual Saturday creation session.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "No standups, no sprints — just building.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Saturday: the day you build what you actually want.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Weekend warrior mode engaged.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "No rush today. What are you curious about?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Saturday is for the things you've been putting off.", bundle: .module, comment: "Welcome greeting"),
    ]

    private static let sunday = [
        String(localized: "Sunday evening prep, or Sunday morning play?", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Lazy Sunday with a sprinkle of productivity.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Sunday: perfect for exploring new ideas.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Rest day coding hits different.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "A gentle Sunday session awaits.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Sunday — the day for thoughtful creation.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Recharge and reflect. Or code wildly. Your call.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Sunday serenity meets creative spark.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "A slow Sunday is a good time for big ideas.", bundle: .module, comment: "Welcome greeting"),
        String(localized: "Take it easy. We can start with something small.", bundle: .module, comment: "Welcome greeting"),
    ]
}
