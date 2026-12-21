package app.mokun.companion.pairing

import app.mokun.client.pairing.PairingFailure
import app.mokun.companion.R

/** The words of one failed pairing: what happened, and the one next step. */
data class FailureCopy(val titleRes: Int, val nextRes: Int, val offersSettings: Boolean = false)

object PairingCopy {
    fun of(failure: PairingFailure): FailureCopy = when (failure) {
        PairingFailure.Expired -> FailureCopy(R.string.pair_failed_expired, R.string.pair_next_new_code)
        PairingFailure.CodeRejected -> FailureCopy(R.string.pair_failed_rejected, R.string.pair_next_new_code)
        PairingFailure.Locked -> FailureCopy(R.string.pair_failed_locked, R.string.pair_next_wait)
        PairingFailure.Unreachable -> FailureCopy(R.string.pair_failed_unreachable, R.string.pair_next_same_network)
        PairingFailure.CertificateMismatch -> FailureCopy(R.string.pair_failed_certificate, R.string.pair_next_new_code)
        PairingFailure.LocalNetworkDenied -> FailureCopy(R.string.pair_failed_local_network, R.string.pair_next_allow_local, offersSettings = true)
        is PairingFailure.Unreadable -> FailureCopy(R.string.pair_failed_unreadable, R.string.pair_next_update)
    }
}
