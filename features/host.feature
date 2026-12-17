Feature: Host bridge interop
  Registered host functions and values can be called from Prose, and host code
  can call Prose verbs and read or write variables.

  Scenario: Host function called from Prose
    Given a host bridge
    And a host function "host-add" that adds numbers
    And a host function "host-label" that prefixes text
    Given a Prose program
      """
      print host-add(2, 3).
      print host-label("Ada").
      """
    When the program runs
    Then the output is
      """
      5
      hello Ada
      """

  Scenario: Host values convert data structures
    Given a host bridge
    And a host value "host-config"
      """
      {"name": "Ada", "scores": [1, 2, 3]}
      """
    And a host function "host-sum" that sums a list
    Given a Prose program
      """
      print host-config.name.
      print host-sum(host-config.scores).
      """
    When the program runs
    Then the output is
      """
      Ada
      6
      """

  Scenario: Host math module registration
    Given a host bridge
    And the host math module is registered with prefix "host-"
    Given a Prose program
      """
      print host-sqrt(9).
      """
    When the program runs
    Then the output is "3"

  Scenario: Host functions echo primitives and collections
    Given a host bridge
    And a host function "host-echo" that echoes its argument
    And a host function "host-true" that returns a boolean true
    And a host function "host-none" that returns nothing
    Given a Prose program
      """
      print host-echo("x").
      list named xs exists.
      xs contains 1, 2.
      print host-echo(xs).
      print host-true().
      print host-none().
      """
    When the program runs
    Then the output is
      """
      x
      [1, 2]
      1
      nothing
      """

  Scenario: Host calls Prose verbs and reads variables
    Given a host bridge
    Given a Prose program
      """
      to double a number
          return the number times 2.
      set outer to 10.
      """
    When the program runs
    Then the host calls Prose verb "double" with 21
    And the host result is "42"
    And the host variable "outer" is "10"

  Scenario: Host calls an overloaded Prose verb
    Given a host bridge
    Given a Prose program
      """
      to describe a number
          return "num ${number}".
      to describe a text
          return "txt ${text}".
      """
    When the program runs
    Then the host calls Prose verb "describe" with 3
    And the host result is "num 3"

  Scenario: Host sets a Prose variable
    Given a host bridge
    Given a Prose program
      """
      print other.
      """
    When the host sets variable "other" to 7
    And the program runs
    Then the output is "7"

  Scenario: Async host function and async Prose verb
    Given a host bridge
    And a host function "host-later" that doubles after a delay
    Given a Prose program
      """
      to slow a number
          wait 0.01 seconds.
          return the number + 1.
      print await host-later(21).
      """
    When the program runs
    Then the output is "42"
    When the host calls Prose verb "slow" asynchronously with 41
    Then the host result is "42"

  Scenario: Prose closure passed to host callback
    Given a host bridge
    And a host function "host-apply-twice" that applies its first argument twice
    Given a Prose program
      """
      set inc to given a number
          return the number plus 1.
      print host-apply-twice(inc, 40).
      """
    When the program runs
    Then the output is "42"

  Scenario: Host function errors become Prose RuntimeError
    Given a host bridge
    And a host function "host-fail" that fails with "host boom"
    Given a Prose program
      """
      print host-fail().
      """
    When the program runs
    Then it fails with "RuntimeError" containing "host boom"

  Scenario: Host synchronous run rejects async programs
    Given a host bridge
    Given a Prose program
      """
      wait 0.01 seconds.
      """
    When the host runs the program synchronously
    Then it fails with "RuntimeError" containing "Program uses async features"
