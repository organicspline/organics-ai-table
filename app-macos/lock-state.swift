// Two sources tell that the Mac is locked: the poll and the notification com.apple.screenIsLocked.
// The notification can be ahead of the poll. Until the poll has caught up, or macOS reports the unlocking, the Mac counts as locked.
// Any program can send such a notification. A false one can only lock, because opening always needs the poll and Touch ID too.
struct LockState {
    private(set) var polled = false
    private var noticed = false
    private var pollCaughtUp = false
    private var explained = false
    private(set) var locks = 0 // a yes counts only if this number is still the same as when it was asked for

    var locked: Bool { polled || noticed }

    // Returns true when the lock is new.
    mutating func poll(_ now: Bool) -> Bool {
        let new = now && !polled
        polled = now
        if now { pollCaughtUp = true } else if pollCaughtUp { unlockNotice() }
        if new { locks += 1 }
        return new
    }
    mutating func lockNotice() {
        noticed = true
        pollCaughtUp = polled
        locks += 1
    }
    mutating func unlockNotice() {
        noticed = false
        explained = false
    }

    // True once when only a notification says that the Mac is locked. It may be a false one, and only a real lock and unlock ends it.
    mutating func explain() -> Bool {
        guard noticed, !pollCaughtUp, !explained else { return false }
        explained = true
        return true
    }
}
