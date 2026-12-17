Feature: Verbs and comparators
  Taught verbs use slots, role labels, hyphenated names, and comparator phrases.

  Scenario: Define and call a verb
    Given a Prose program
      """
      to double a number
          return the number times 2.
      print double(21).
      """
    When the program runs
    Then the output is "42"

  Scenario: One-line verb definition
    Given a Prose program
      """
      to double a number return the number * 2.
      print double(21).
      """
    When the program runs
    Then the output is "42"

  Scenario: Role labels can be reordered
    Given a Prose program
      """
      to transfer a number from a number to a number
          print the from number.
          print the to number.
      transfer 50 to 2 from 1.
      transfer 50 from 1 to 2.
      transfer(50, 1, 2).
      """
    When the program runs
    Then the output is
      """
      1
      2
      1
      2
      1
      2
      """

  Scenario: Hyphenated verb command phrase
    Given a Prose program
      """
      to add-bonus a number using a number
          return the number plus the using number.
      add bonus 10 using 5.
      print it.
      print add-bonus(10, 5).
      """
    When the program runs
    Then the output is
      """
      15
      15
      """

  Scenario: User-defined comparator phrase
    Given a Prose program
      """
      to is-a-multiple-of a number using a number
          return the number modulo the using number is equal to 0.
      if 15 is a multiple of 5
          print "yes".
      if 15 is a multiple of 4
          print "bad".
      otherwise
          print "no".
      """
    When the program runs
    Then the output is
      """
      yes
      no
      """

  Scenario: Longest built-in comparator phrase wins
    Given a Prose program
      """
      if 5 is greater than or equal to 5
          print "ge".
      if 5 is greater than or equal to 6
          print "bad".
      otherwise
          print "lt".
      """
    When the program runs
    Then the output is
      """
      ge
      lt
      """

  Scenario: Then and pipe thread values
    Given a Prose program
      """
      split("a/b", "/") then uppercase() then join("-").
      print it.
      "hello" | uppercase() | reverse().
      print it.
      """
    When the program runs
    Then the output is
      """
      A-B
      OLLEH
      """

  Scenario: Closures capture and role slots bind
    Given a Prose program
      """
      set adder to given a number using a number
          return the number plus the using number.
      print adder(2, 3).
      to tag a text
          return given a number
              return the text followed by the number.
      set f to tag("v=").
      print f(7).
      """
    When the program runs
    Then the output is
      """
      5
      v=7
      """

  Scenario: Zero-slot closure mutates captured variable
    Given a Prose program
      """
      set n to 0.
      set inc to given
          increase n by 1.
          return n.
      print inc().
      print inc().
      """
    When the program runs
    Then the output is
      """
      1
      2
      """

  Scenario: Zero-argument verb and bare verb implied value
    Given a Prose program
      """
      to sayHello
          print "Hello".
      sayHello.
      set x to "hello".
      uppercase().
      print it.
      """
    When the program runs
    Then the output is
      """
      Hello
      HELLO
      """

  Scenario: Noun and participle forms after verb results
    Given a Prose program
      """
      to double a number
          return the number * 2.
      double 21.
      print the doubled value.
      split("a/b", "/").
      print the first split.
      print the second split.
      print the first and the second.
      """
    When the program runs
    Then the output is
      """
      42
      a
      b
      a b
      """

  Scenario: Print with no argument prints it
    Given a Prose program
      """
      uppercase("hello").
      print.
      """
    When the program runs
    Then the output is "HELLO"

  Scenario: Point-free taught verb composes
    Given a Prose program
      """
      to shout a text
          return uppercase(trim(the text)).
      print shout("  hi  ").
      """
    When the program runs
    Then the output is "HI"

  Scenario: Role type references bind their declared type
    Given a Prose program
      """
      to show-source a number from a text
          print the from text.
      show-source 1 from "checking".
      """
    When the program runs
    Then the output is "checking"

  Scenario: Each remains bound to the last item after keep
    Given a Prose program
      """
      list named scores exists.
      scores contains 1, 5, and 9.
      print filter(scores, each > 4).
      keep scores where each > 5.
      print those.
      print others.
      print "last=${each}".
      """
    When the program runs
    Then the output is
      """
      [5, 9]
      [9]
      [1, 5]
      last=9
      """

  Scenario: Articles are optional in declarations and slots
    Given a Prose program
      """
      person named ada exists.
      a client named bob exists.
      print ada.
      print bob.
      """
    When the program runs
    Then the output is
      """
      ada
      bob
      """

  Scenario: Overloaded verb dispatches on argument types
    Given a Prose program
      """
      to describe a number
          return "num ${number}".
      to describe a text
          return "txt ${text}".
      print describe(3).
      print describe("hi").
      """
    When the program runs
    Then the output is
      """
      num 3
      txt hi
      """

  Scenario: Overloaded command calls dispatch by roles and types
    Given a Prose program
      """
      to move a number from a number to a number
          return the from number + the to number.
      to move a text from a text to a text
          return the from text followed by "-" followed by the to text.
      move 5 from 1 to 2.
      print it.
      move "a" to "b" from "c".
      print it.
      """
    When the program runs
    Then the output is
      """
      3
      c-b
      """

  Scenario: Overloaded verbs dispatch by arity
    Given a Prose program
      """
      to total a number
          return the number.
      to total a number using a number
          return the number plus the using number.
      print total(5).
      print total(5, 3).
      total 5.
      print it.
      total 5 using 3.
      print it.
      """
    When the program runs
    Then the output is
      """
      5
      8
      5
      8
      """

  Scenario: Overloaded verbs dispatch on custom entity types
    Given a Prose program
      """
      to show a person
          return "person".
      to show a client
          return "client".
      a person named ada exists.
      a client named bob exists.
      print show(ada).
      print show(bob).
      """
    When the program runs
    Then the output is
      """
      person
      client
      """

  Scenario: Redefining the same overload replaces it
    Given a Prose program
      """
      to pick a number
          return 1.
      to pick a number
          return 2.
      to pick a text
          return 3.
      print pick(0).
      print pick("x").
      """
    When the program runs
    Then the output is
      """
      2
      3
      """

  Scenario: First-class overloaded verb dispatches under map
    Given a Prose program
      """
      to code a number
          return the number times 10.
      to code a text
          return length(the text).
      list named xs exists.
      xs contains 2, "abc", and 3.
      print map(xs, code).
      """
    When the program runs
    Then the output is "[20, 3, 30]"

  Scenario: Overloaded verb maps over a list when no list overload exists
    Given a Prose program
      """
      to twice a number
          return the number * 2.
      to twice a text
          return the text followed by the text.
      list named xs exists.
      xs contains 1, 2, and 3.
      print twice(xs).
      """
    When the program runs
    Then the output is "[2, 4, 6]"

  Scenario: User overload replaces a built-in comparator
    Given a Prose program
      """
      to is-divisible-by a number using a number
          return the number is equal to the using number.
      if 6 is divisible by 6
          print "custom".
      if 6 is divisible by 3
          print "bad".
      otherwise
          print "builtin".
      """
    When the program runs
    Then the output is
      """
      custom
      builtin
      """
