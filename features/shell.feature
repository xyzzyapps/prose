Feature: Files, shell, REPL, and completion
  File operations respect the interpreter working directory and stay isolated.

  Scenario: Write, fileexists, cat, and delete
    Given a temporary working directory
    Given a Prose program
      """
      write "xyz" to the file "_t_esh.txt".
      print fileexists("_t_esh.txt").
      print cat("_t_esh.txt").
      delete the file "_t_esh.txt".
      """
    When the program runs
    Then the output is
      """
      1
      xyz
      """

  Scenario: It's field and there after write
    Given a temporary working directory
    Given a Prose program
      """
      set u1 to dictionary of type is "user" and name is "Bob"
      print it's name
      write "z" to the file "_a_there.txt"
      print cat(there)
      delete the file there
      """
    When the program runs
    Then the output is
      """
      Bob
      z
      """

  Scenario: Change directory updates interpreter not process
    Given a temporary working directory
    Given a temporary directory "sub"
    Given a Prose program
      """
      change directory to "sub".
      write "x" to the file "inside.txt".
      """
    When the program runs
    Then the file "sub/inside.txt" contains "x"
    And the process working directory is unchanged

  Scenario: Backtick command in print
    Given a temporary working directory
    Given a Prose program
      """
      print `echo esh-shell`.
      """
    When the program runs
    Then the output contains "esh-shell"

  Scenario: Bare backtick command
    Given a temporary working directory
    Given a Prose program
      """
      `echo bare-ok`.
      """
    When the program runs
    Then the output contains "bare-ok"

  Scenario: List files in temporary directory
    Given a temporary working directory
    Given a temporary file "note.txt"
      """
      hello
      """
    Given a Prose program
      """
      print length(list-files(".")) is greater than 0.
      """
    When the program runs
    Then the output is "1"

  Scenario: Shell API runs a file
    Given a temporary working directory
    Given a temporary file "probe.prose"
      """
      a number named n exists.
      set n to 7.
      print n.
      """
    When the shell runs the file "probe.prose"
    Then the output is "7"

  Scenario: Shell API reports a missing file
    Given a temporary working directory
    When the shell runs the file "missing.prose"
    Then it fails

  Scenario: Shell API preserves the original decorated source
    Given a temporary working directory
    Given a temporary file "bad.prose"
      """
      **print** nope.
      """
    When the shell runs the file "bad.prose"
    Then it fails
    And the shell error source contains "**print**"

  Scenario: REPL executes statements with persistent state
    When the REPL executes
      """
      set greeting to "Hi".
      print greeting.
      """
    When the REPL executes
      """
      a number named n exists.
      set n to 7.
      print n.
      """
    Then the REPL output contains "Hi"
    And the REPL output contains "7"

  Scenario: REPL environment info does not crash
    When the REPL shows environment info
    Then it succeeds

  Scenario: Tab on an empty line gives no completions
    When the REPL completes ""
    Then completions are empty

  Scenario: Keyword completion
    When the REPL completes "pri"
    Then completions include "print"

  Scenario: Completion is lowercase
    When the REPL completes "Pri"
    Then completions are empty

  Scenario: Dot-command completion
    When the REPL completes ".ex"
    Then completions include ".exit"
