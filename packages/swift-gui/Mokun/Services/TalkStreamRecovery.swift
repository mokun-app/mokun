// Services/TalkStreamRecovery.swift
// The Mac's reading of a failed talk stream as an HTTP status; the decisions are the kit's.

import MokunGUIKit
import Foundation

extension TalkStreamRecovery {
    static func isRetryable(_ error: Error) -> Bool {
        var status: Int?
        if case APIError.httpStatus(let code, _) = error { status = code }
        return isRetryable(error, httpStatus: status)
    }
}
