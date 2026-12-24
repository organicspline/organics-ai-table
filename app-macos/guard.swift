// Guard: asks for Touch ID and reports when the Mac gets locked.
// stdin "ask" -> stdout "yes" or "no". Also "locked" as soon as the Mac is locked. Ends with stdin.
// "texts <reason>\t<cancel button>" before "ask" sets the words of the prompt, otherwise they are English.
// "unconfirmed" before a "no": only a notification says so, see lock-state.swift.
import AppKit
import LocalAuthentication

setvbuf(stdout, nil, _IOLBF, 0)

// The field CGSSessionScreenIsLocked is not documented by Apple. macOS leaves it out while the Mac is unlocked, so a missing field
// counts as unlocked. If Apple ever renames it, this poll no longer sees the lock and only the notification reports it.
// Without a session or without the screen the Mac counts as locked.
func macLocked() -> Bool {
    guard let session = CGSessionCopyCurrentDictionary() as? [String: Any],
          session[kCGSessionOnConsoleKey as String] as? Bool == true else { return true }
    return session["CGSSessionScreenIsLocked"] as? Bool ?? false
}

// Everything below runs on the main thread.
var context: LAContext?
var state = LockState()
var unlockReason = "unlock the display that controls your agents"
var keepLocked = "Keep locked"

func reportLocked() {
    print("locked")
    context?.invalidate() // closes an open Touch ID prompt, its answer is then "no"
}

func check() {
    if state.poll(macLocked()) { reportLocked() }
}

func setTexts(_ line: String) {
    let parts = line.dropFirst("texts ".count).split(separator: "\t")
    guard parts.count == 2 else { return }
    unlockReason = String(parts[0]) // must not be empty, macOS then refuses to ask
    keepLocked = String(parts[1])
}

func ask() {
    guard context == nil else { return }
    check()
    if state.explain() { print("unconfirmed") }
    guard !state.locked else { return print("no") }
    let c = LAContext()
    context = c
    let locks = state.locks
    c.touchIDAuthenticationAllowableReuseDuration = 0
    c.localizedCancelTitle = keepLocked
    let timeout = DispatchWorkItem { c.invalidate() }
    DispatchQueue.main.asyncAfter(deadline: .now() + 30, execute: timeout)
    // Touch ID, or else the password of the Mac.
    c.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: unlockReason) { ok, _ in
        DispatchQueue.main.async {
            timeout.cancel()
            context = nil
            check()
            print(ok && !state.locked && state.locks == locks ? "yes" : "no")
        }
    }
}

Thread.detachNewThread {
    while let line = readLine() {
        if line == "ask" { DispatchQueue.main.async(execute: ask) }
        else if line.hasPrefix("texts ") { DispatchQueue.main.async { setTexts(line) } }
    }
    exit(0)
}

final class LockObserver: NSObject {
    @objc func locked() {
        state.lockNotice()
        reportLocked()
    }
    @objc func unlocked() { state.unlockNotice() }
}
let observer = LockObserver()
// deliverImmediately: otherwise macOS holds notifications back while this program is in the background, and it always is.
for (name, action) in [("com.apple.screenIsLocked", #selector(LockObserver.locked)), ("com.apple.screenIsUnlocked", #selector(LockObserver.unlocked))] {
    DistributedNotificationCenter.default().addObserver(observer, selector: action, name: Notification.Name(name), object: nil, suspensionBehavior: .deliverImmediately)
}
check()
Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in check() }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
app.run()
