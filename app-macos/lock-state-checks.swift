// Checks for lock-state.swift. guard.test.mjs compiles both and runs the result.
func expect(_ ok: Bool, _ name: String) { print("\(ok ? "ok" : "FAIL") \(name)") }

var a = LockState()
let before = a.locks
a.lockNotice()
_ = a.poll(false)
expect(a.locked, "a stale poll after the notification does not unlock")
expect(a.locks != before, "the notification voids a pending yes")
expect(a.poll(true) && !a.poll(true), "the poll reports a lock once")
_ = a.poll(false)
expect(!a.locked, "unlocked once the poll has seen both")
expect(a.locks != before, "a pending yes stays void after unlocking")

var b = LockState()
_ = b.poll(true)
b.lockNotice()
_ = b.poll(false)
expect(!b.locked, "poll first, notification second")

var c = LockState()
c.lockNotice()
c.unlockNotice()
expect(!c.locked, "the unlock notification ends a lock notification")

var d = LockState()
_ = d.poll(true)
d.unlockNotice()
expect(d.locked, "a false unlock notification does not beat the poll")

var e = LockState()
expect(!e.explain(), "nothing to explain without a notification")
e.lockNotice()
expect(e.explain() && !e.explain(), "a notification the poll does not confirm is explained once")
e.lockNotice()
expect(!e.explain(), "more notifications do not repeat the explanation")
expect(e.locked, "explaining unlocks nothing")
_ = e.poll(true)
_ = e.poll(false)
expect(!e.locked, "locking and unlocking the Mac ends it")
e.lockNotice()
expect(e.explain(), "the next false notification is explained again")

var f = LockState()
f.lockNotice()
_ = f.poll(true)
expect(!f.explain(), "a real lock needs no explanation")
print("done")
