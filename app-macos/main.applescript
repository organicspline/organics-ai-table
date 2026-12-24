-- Starts the display and stops it on quitting. build-app.sh turns this into "AI Table.app".
property pid : ""
property clone : "" -- folder of the project
property node : ""
property displayPrograms : "start\\.mjs --|bridge\\.mjs --|table\\.mjs demo|table\\.mjs flash" -- for pgrep, see DISPLAY_PROGRAMS in board.mjs

on run
	set pid to ""
	start()
end run

on reopen
	if not alive() then start()
end reopen

-- build-app.sh writes both paths into Info.plist. They only ever go to the shell as quoted form.
on readPaths(infoFile)
	set clone to stored("OrganicsCloneFolder", infoFile)
	set node to stored("OrganicsNode", infoFile)
end readPaths

on stored(key, infoFile)
	try
		return do shell script "/usr/bin/plutil -extract " & key & " raw -o - " & quoted form of infoFile
	end try
	return ""
end stored

on works(test)
	try
		do shell script test
		return true
	end try
	return false
end works

-- What keeps the app from starting and what to do about it, or "". Always English: the other languages need this folder and Node.
on problem()
	if clone is "" or node is "" then return "The app does not know where its files are. Build it again with app-macos/build-app.sh in the project folder."
	if not works("/bin/test -f " & quoted form of (clone & "/bridge/start.mjs")) then return "The project folder is no longer at:" & return & clone & return & return & "Move it back, or build the app again with app-macos/build-app.sh in the new folder."
	set reason to nodeProblem()
	if reason is "" then return ""
	return reason & return & return & "Install Node 24 or newer (https://nodejs.org). Then build the app again with this command in Terminal:" & return & quoted form of (clone & "/app-macos/build-app.sh")
end problem

on nodeProblem()
	if not works("/bin/test -x " & quoted form of node) then return "Node.js is no longer at " & node & "."
	try
		set major to (do shell script quoted form of node & " -p 'process.versions.node.split(\".\")[0]'") as integer
	on error
		return "Node.js does not start: " & node
	end try
	if major < 24 then return "This Node.js is version " & major & ", and that is too old: " & node
	return ""
end nodeProblem

-- A command that runs a program from the folder bridge.
on inBridge(command)
	return "cd " & quoted form of (clone & "/bridge") & " && " & command
end inBridge

on showNotStarting(reason)
	set {stoppedText, notStartingText, quitButton, closeButton, restartButton} to texts()
	activate
	display dialog notStartingText & return & return & reason with title "AI Table" buttons {quitButton} default button quitButton with icon caution
end showNotStarting

-- The words of the windows in the chosen language, see app-texts.mjs. They are only shown, never run. English if that fails.
on texts()
	try
		set found to paragraphs of (do shell script inBridge(quoted form of node & " app-texts.mjs"))
		if (count of found) is 5 then return found
	end try
	return {"The display program has ended.", "AI Table could not start.", "Quit", "Close", "Restart"}
end texts

-- Runs notice.mjs and returns its code and what it says: 0 accepted, 3 not accepted, anything else is an error.
on notice(mode)
	try
		do shell script inBridge(quoted form of node & " notice.mjs " & mode)
		return {0, ""}
	on error message number code
		return {code, message}
	end try
end notice

-- The safety notice comes before the first start. start.mjs refuses without it too, so this only asks.
-- notice.mjs shows the window and saves the answer itself: no option of it accepts without a person.
on accepted()
	-- Broken settings are not handled here, start.mjs reports them.
	if item 1 of notice("--check") is not 3 then return true
	set {code, message} to notice("--dialog")
	if code is 0 then return true
	if code is not 3 then showNotStarting(message)
	return false
end accepted

on start()
	set here to POSIX path of (path to me)
	readPaths(here & "Contents/Info.plist")
	set reason to problem()
	if reason is not "" then
		showNotStarting(reason)
		quit
		return
	end if
	if not accepted() then
		quit
		return
	end if
	set pid to runProgram(here & "Contents/Helpers/AI Table")
end start

-- Returns the process number. The serial number of the display comes from the settings.
-- --node: the bridge gets this path too. Node itself only knows the folder of its version, and Homebrew deletes that.
-- Each start empties the log, except while another display writes to it. start.mjs then refuses and says so in there.
on runProgram(guard)
	set emptyLog to ": > ~/Library/Logs/organics-ai-table.log; "
	if works("/usr/bin/pgrep -f " & quoted form of displayPrograms) then set emptyLog to ""
	return do shell script inBridge("{ " & emptyLog & "nohup " & quoted form of node & " start.mjs --node " & quoted form of node & " --guard " & quoted form of guard & ¬
		" --parent $PPID >> ~/Library/Logs/organics-ai-table.log 2>&1 < /dev/null & echo $!; }")
end runProgram

on alive()
	if pid is "" then return false
	try
		do shell script "kill -0 " & pid
		return true
	on error
		return false
	end try
end alive

on idle
	if pid is not "" and not alive() then
		set pid to ""
		set reason to do shell script "tail -n 3 ~/Library/Logs/organics-ai-table.log"
		set {stoppedText, notStartingText, quitButton, closeButton, restartButton} to texts()
		activate
		display dialog stoppedText & return & return & reason with title "AI Table" buttons {closeButton, restartButton} default button restartButton
		if button returned of result is restartButton then
			start()
		else
			quit
		end if
	end if
	return 3
end idle

on quit
	if pid is not "" then
		-- Empty it first, or "idle" reports a crash meanwhile and holds up quitting.
		set old to pid
		set pid to ""
		try
			-- Wait a moment so that the access still gets revoked.
			do shell script "kill " & old & "; for i in $(seq 1 50); do kill -0 " & old & " 2>/dev/null || break; sleep 0.2; done"
		end try
	end if
	continue quit
end quit
