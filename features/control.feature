Feature: Control flow
  Choices, loops, and jumps use the same indented blocks in both runtimes.

  Scenario: If with otherwise
    Given a Prose program
      """
      set x to 10.
      if x is greater than 5
          print "yes".
      otherwise
          print "no".
      """
    When the program runs
    Then the output is "yes"

  Scenario: While with break
    Given a Prose program
      """
      set n to 0.
      while true
          increase n by 1.
          if n == 2
              break.
      print n.
      """
    When the program runs
    Then the output is "2"

  Scenario: For every with continue
    Given a Prose program
      """
      list named xs exists.
      xs contains 1, 2, and 3.
      for every n in xs
          if n == 2
              continue.
          print n.
      """
    When the program runs
    Then the output is
      """
      1
      3
      """

  Scenario: Range loop uses each
    Given a Prose program
      """
      for every number from 1 to 3
          print each.
      """
    When the program runs
    Then the output is
      """
      1
      2
      3
      """

  Scenario: Single-line blocks
    Given a Prose program
      """
      set x to 10.
      if x > 5 print "yes" otherwise print "no".
      set n to 0.
      while n < 3 increase n by 1.
      print n.
      """
    When the program runs
    Then the output is
      """
      yes
      3
      """

  Scenario: Numbered item acts as a jump label
    Given a Prose program
      """
      a number named c exists.
      set c to 0.
      1. increase c by 1.
      if c is less than 2
          jump to the label 1.
      print c.
      """
    When the program runs
    Then the output is "2"

  Scenario: Every with break
    Given a Prose program
      """
      set n to 0.
      every 0 seconds
          increase n by 1.
          if n >= 3
              break.
      print n.
      """
    When the program runs
    Then the output is "3"

  Scenario: After zero seconds runs immediately
    Given a Prose program
      """
      after 0 seconds print "tick".
      """
    When the program runs
    Then the output is "tick"

  Scenario: Whitespace-only lines do not end an indented block
    Given a Prose program
      """
      to greet
          print "a".
          
          print "b".
      greet.
      """
    When the program runs
    Then the output is
      """
      a
      b
      """

  Scenario: Boolean and not combinations
    Given a Prose program
      """
      set a to true and false.
      set b to true or false.
      print a.
      print b.
      print not true.
      print !false.
      """
    When the program runs
    Then the output is
      """
      0
      1
      0
      1
      """

  Scenario: Comparisons and indexing
    Given a Prose program
      """
      if 3 > 1 and 2 == 2
          print "ok".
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
      ok
      a
      b
      c
      z
      q
      """
