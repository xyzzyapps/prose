Feature: Error handling
  Invalid input fails with consistent Prose error kinds in both runtimes.

  Scenario: Capitalized keyword is rejected
    Given a Prose program
      """
      Print "hi".
      """
    When the program runs
    Then it fails with "SyntaxError" containing "lowercase"

  Scenario: Colon syntax is rejected
    Given a Prose program
      """
      if x > 5:
          print "yes".
      """
    When the program runs
    Then it fails with "SyntaxError" containing "Do not use"

  Scenario: Equals sign is not assignment
    Given a Prose program
      """
      a = 2.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Division by zero
    Given a Prose program
      """
      print 1 / 0.
      """
    When the program runs
    Then it fails with "RuntimeError" containing "Division by zero"

  Scenario: Undefined variable
    Given a Prose program
      """
      print missing.
      """
    When the program runs
    Then it fails with "NameError" containing "does not exist"

  Scenario: Verb slot type mismatch
    Given a Prose program
      """
      to greet a person
          print the person.
      greet "Ada".
      """
    When the program runs
    Then it fails with "TypeError" containing "expected a person"

  Scenario: Overloaded verb rejects unmatched argument types
    Given a Prose program
      """
      to describe a number
          return "num".
      to describe a text
          return "txt".
      a person named ada exists.
      print describe(ada).
      """
    When the program runs
    Then it fails with "TypeError" containing "no matching overload"

  Scenario: Unknown comparator phrase
    Given a Prose program
      """
      if 3 is foobar baz 1
          print "x".
      """
    When the program runs
    Then it fails with "SyntaxError" containing "Unknown comparator phrase"

  Scenario: Missing role in command call
    Given a Prose program
      """
      to transfer a number from a number to a number
          print the from number.
      transfer 50 from 1.
      """
    When the program runs
    Then it fails with "SyntaxError" containing "missing role"

  Scenario: Duplicate role in command call
    Given a Prose program
      """
      to transfer a number from a number to a number
          print the from number.
      transfer 50 from 1 from 2.
      """
    When the program runs
    Then it fails with "SyntaxError" containing "supplied twice"

  Scenario: Malformed wait form
    Given a Prose program
      """
      wait 2.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Shell failure outside try
    Given a Prose program
      """
      execute the shell command `no-such-command`.
      """
    When the program runs
    Then it fails with "RuntimeError"

  Scenario: Shell failure caught with catch
    Given a Prose program
      """
      try execute the shell command `no-such-command` and catch the error into err print "Caught: ${err}".
      """
    When the program runs
    Then the output contains "Caught:"

  Scenario: Dynamic code error points at the outer line
    Given a Prose program
      """
      set snippet to "print missing.".
      execute the text inside snippet.
      """
    When the program runs
    Then it fails with "RuntimeError" containing "In dynamic code (from line 2)"

  Scenario: Finally runs when catching a returning verb
    Given a Prose program
      """
      to f
          try
              return 1 / 0.
          catch the error into err
              return 2.
          finally
              print "finally".
      print f().
      """
    When the program runs
    Then the output is
      """
      finally
      2
      """

  Scenario: Capitalized variable name is rejected
    Given a Prose program
      """
      set Age to 30.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Capitalized declaration name is rejected
    Given a Prose program
      """
      a number named Age exists.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Capitalized interpolation name is rejected
    Given a Prose program
      """
      set name to "Ada".
      print "${Name}".
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Capitalized entity name is rejected
    Given a Prose program
      """
      a user named Alice exists.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Capitalized type name is rejected
    Given a Prose program
      """
      a Person named ada exists.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Capitalized literal is rejected
    Given a Prose program
      """
      print True.
      """
    When the program runs
    Then it fails

  Scenario: Capitalized builtin call is rejected
    Given a Prose program
      """
      print Uppercase("hi").
      """
    When the program runs
    Then it fails

  Scenario: Parenthesized statement is rejected
    Given a Prose program
      """
      print (print "x").
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Result is syntax is gone
    Given a Prose program
      """
      to f
          result is 1.
      f().
      """
    When the program runs
    Then it fails with "NameError" containing "does not exist"

  Scenario: Function and variable namespace collision
    Given a Prose program
      """
      set map to 1.
      """
    When the program runs
    Then it fails with "NameError" containing "already a function"

  Scenario: Variable and verb namespace collision
    Given a Prose program
      """
      set f to 1.
      to f
          return 2.
      """
    When the program runs
    Then it fails with "NameError" containing "already a variable"

  Scenario: Unknown role in command call
    Given a Prose program
      """
      to transfer a number from a number to a number
          print the from number.
      transfer 50 with 1 from 2.
      """
    When the program runs
    Then it fails with "SyntaxError" containing "no role \"with\""

  Scenario: Duplicate role declaration
    Given a Prose program
      """
      to mix a number using a number using a number
          print "x".
      """
    When the program runs
    Then it fails with "SyntaxError" containing "declared twice"

  Scenario: First slot cannot have role label
    Given a Prose program
      """
      to mix using a number
          print "x".
      """
    When the program runs
    Then it fails with "SyntaxError" containing "first slot is positional"

  Scenario: Slot after first needs role label
    Given a Prose program
      """
      to mix a number a number
          print "x".
      """
    When the program runs
    Then it fails with "SyntaxError" containing "needs a role label"

  Scenario: Role words cannot be variables
    Given a Prose program
      """
      set with to 1.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Malformed schedule form
    Given a Prose program
      """
      schedule 2
          print "x".
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Malformed listen form
    Given a Prose program
      """
      listen to
          print "x".
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Markdown does not strip markup across lines
    Given a Prose program
      """
      *print "x".
      *"y".
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Old fetched wrapper is rejected
    Given a Prose program
      """
      set x to the fetched content of the url "https://x.test".
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Old filtered-by wrapper is rejected
    Given a Prose program
      """
      set x to scores filtered-by each > 1.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Old dictionary wrapper is rejected
    Given a Prose program
      """
      print the value for "k" inside d.
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Old sum wrapper fails
    Given a Prose program
      """
      list named xs exists.
      xs contains 1, 2.
      set x to the sum of xs.
      """
    When the program runs
    Then it fails

  Scenario: Spaced builtin call is rejected
    Given a Prose program
      """
      set x to parse json("{}").
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Spaced hyphenated call is rejected
    Given a Prose program
      """
      print transfer money(5, 10, 20).
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Compound comparison surface is removed
    Given a Prose program
      """
      if age-greater-than 18
          print "x".
      """
    When the program runs
    Then it fails with "SyntaxError"

  Scenario: Fetch rejects non-http URLs
    Given a Prose program
      """
      set page to fetch("file:///etc/passwd").
      """
    When the program runs
    Then it fails with "RuntimeError"

  Scenario: Native builtin failure is a Prose RuntimeError
    Given a Prose program
      """
      print unlink("definitely-not-there-prose-xyz.txt").
      """
    When the program runs
    Then it fails with "RuntimeError"

  Scenario: Print reports the real trailing parse error
    Given a Prose program
      """
      print "a" (1 +
      """
    When the program runs
    Then it fails with "SyntaxError"
    And the error message does not contain "Expected \".\" but got"

  Scenario: One-line try catch succeeds
    Given a Prose program
      """
      try print "ok" and catch the error into err print "caught".
      """
    When the program runs
    Then the output is "ok"

  Scenario: One-line try catch without conjunction catches errors
    Given a Prose program
      """
      try print missing catch the error into err print "caught".
      """
    When the program runs
    Then the output is "caught"

  Scenario: Block try catch catches errors
    Given a Prose program
      """
      try
          execute the shell command `no-such-command`.
      catch the error into err
          print "Caught: ${err}".
      """
    When the program runs
    Then the output contains "Caught:"

  Scenario: Finally runs after return in sync verb
    Given a Prose program
      """
      to f
          try
              return 1.
          finally
              print "sync finally".
      print f().
      """
    When the program runs
    Then the output is
      """
      sync finally
      1
      """

  Scenario: Undefined closure scope variable raises NameError
    Given a Prose program
      """
      to inner
          print local.
      to outer
          set local to 5.
          inner.
      outer.
      """
    When the program runs
    Then it fails with "NameError" containing "Variable \"local\" does not exist"

  Scenario: Assignment updates captured variable
    Given a Prose program
      """
      set x to 1.
      to bump
          increase x by 1.
      bump.
      bump.
      print x.
      """
    When the program runs
    Then the output is "3"
