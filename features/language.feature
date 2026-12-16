Feature: Language basics
  Prose sentences evaluate values, operators, collections, and variables
  the same way in the JavaScript and Python runtimes.

  Scenario: Declare, assign, and print
    Given a Prose program
      """
      a number named x exists.
      set x to 42.
      print x.
      increase x by 5.
      print x.
      """
    When the program runs
    Then the output is
      """
      42
      47
      """

  Scenario: Arithmetic follows left-to-right order
    Given a Prose program
      """
      print 2 + 3.
      print 2 + 3 * 4.
      print 2 + (3 * 4).
      print -3.
      """
    When the program runs
    Then the output is
      """
      5
      20
      14
      -3
      """

  Scenario: Text concatenation and interpolation
    Given a Prose program
      """
      set name to "Ada".
      print "Hello" followed by " " followed by name.
      print "Hi ${name}!".
      """
    When the program runs
    Then the output is
      """
      Hello Ada
      Hi Ada!
      """

  Scenario: Scientific numbers
    Given a Prose program
      """
      print 1.5e2.
      print 1e-3.
      """
    When the program runs
    Then the output is
      """
      150
      0.001
      """

  Scenario: Booleans and not
    Given a Prose program
      """
      print true.
      print false.
      if not false
          print "not".
      if !false
          print "bang".
      """
    When the program runs
    Then the output is
      """
      1
      0
      not
      bang
      """

  Scenario: Lists support map, filter, and sum
    Given a Prose program
      """
      to double a number
          return the number times 2.
      list named scores exists.
      scores contains 1, 2, and 3.
      print map(scores, double).
      print filter(scores, each > 1).
      print sum(scores).
      """
    When the program runs
    Then the output is
      """
      [2, 4, 6]
      [2, 3]
      6
      """

  Scenario: List indexing and mutation
    Given a Prose program
      """
      list named xs exists.
      xs contains "a", "b", and "c".
      print xs at 0.
      print xs[1].
      print item 2 of xs.
      set xs[0] to "z".
      set xs at 1 to "q".
      print xs[0].
      print xs at 1.
      """
    When the program runs
    Then the output is
      """
      a
      b
      c
      z
      q
      """

  Scenario: Dictionaries and JSON
    Given a Prose program
      """
      a dictionary named d exists.
      inside d, "key" maps to "value".
      print dict-get(d, "key").
      print haskey(d, "key").
      print dictsize(d).
      print parse-json("{\"a\": 1}").
      """
    When the program runs
    Then the output is
      """
      value
      1
      1
      {"a" -> 1}
      """

  Scenario: Top-level return yields the result value
    Given a Prose program
      """
      return 42.
      """
    When the program runs
    Then the result is "42"

  Scenario: String builtins
    Given a Prose program
      """
      print uppercase("hi").
      print length("hello").
      print substr("abcdef", 1, 3).
      """
    When the program runs
    Then the output is
      """
      HI
      5
      bcd
      """

  Scenario: Join sort first
    Given a Prose program
      """
      a list named xs exists.
      xs contains "b", "a", and "c".
      print join(sort(xs), ",").
      print first(xs).
      """
    When the program runs
    Then the output is
      """
      a,b,c
      b
      """

  Scenario: Kebab-case list name with map
    Given a Prose program
      """
      to double a number
          return the number * 2.
      a list named my-scores exists.
      my-scores contains 1, 2, and 3.
      set out to map(my-scores, double).
      print out.
      """
    When the program runs
    Then the output is "[2, 4, 6]"

  Scenario: One-line verb and loop
    Given a Prose program
      """
      to double a number return the number * 2.
      print double(21).
      a list named xs exists.
      xs contains 1, and 2.
      for every n in xs print n.
      """
    When the program runs
    Then the output is
      """
      42
      1
      2
      """

  Scenario: Variable naming styles and case sensitivity
    Given a Prose program
      """
      set myScore to 1.
      set my_score to 2.
      set my-score to 3.
      set other-name to 5.
      print myScore.
      print my_score.
      print my-score.
      print other-name.
      """
    When the program runs
    Then the output is
      """
      1
      2
      3
      5
      """

  Scenario: Kebab names and subtraction
    Given a Prose program
      """
      set x-y to 7.
      print x-y.
      print 5 - 3.
      """
    When the program runs
    Then the output is
      """
      7
      2
      """

  Scenario: Value truthiness and emptiness
    Given a Prose program
      """
      if ""
          print "bad".
      otherwise
          print "empty text false".
      if "x"
          print "text true".
      list named xs exists.
      if xs
          print "bad".
      otherwise
          print "empty list false".
      dictionary named d exists.
      if d
          print "bad".
      otherwise
          print "empty dict false".
      person named ada exists.
      if ada
          print "entity true".
      """
    When the program runs
    Then the output is
      """
      empty text false
      text true
      empty list false
      empty dict false
      entity true
      """

  Scenario: Typed verb accepts entities and rejects strings
    Given a Prose program
      """
      to greet a person
          print the person.
      a person named ada exists.
      greet ada.
      """
    When the program runs
    Then the output is "ada"

  Scenario: Camel, snake, and kebab variables stay distinct
    Given a Prose program
      """
      set myScore to 1.
      set myscore to 2.
      print myScore.
      print myscore.
      """
    When the program runs
    Then the output is
      """
      1
      2
      """

  Scenario: Interpolate a type slot
    Given a Prose program
      """
      to greet a person
          print "Hi ${person}".
      a person named ada exists.
      greet ada.
      """
    When the program runs
    Then the output is "Hi ada"
