Feature: Engine behavior
  Tokenization, recovery, limits, tracing, versioning, and graph limits.

  Scenario: Tokenizes a declaration
    Given a Prose program
      """
      a number named x exists.
      """
    When the source is tokenized
    Then there are more than 5 tokens
    And the token types include "WORD"

  Scenario: Emits INDENT and DEDENT
    Given a Prose program
      """
      if x
          print "y".
      """
    When the source is tokenized
    Then the token types include "INDENT"
    And the token types include "DEDENT"

  Scenario: Scientific number tokens
    Given a Prose program
      """
      1e-3 2.5E+2
      """
    When the source is tokenized
    Then the token values include "1e-3"
    And the token values include "2.5E+2"

  Scenario: UTF-8 BOM is ignored
    Given a Prose program with a UTF-8 BOM
      """
      print "bom-ok".
      """
    When the program runs
    Then the output is "bom-ok"

  Scenario: Recover mode continues after a bad statement
    Given a Prose program
      """
      Print "x".
      print "y".
      """
    When the program runs in recover mode
    Then the output is "y"

  Scenario: Recover mode skips to newline when period is omitted
    Given a Prose program
      """
      Print "x"
      print "y"
      """
    When the program runs in recover mode
    Then the output is "y"

  Scenario: Step limit halts runaway loops
    Given a Prose program
      """
      set n to 0.
      while true
          increase n by 1.
      """
    When the program runs with step limit 500
    Then it fails with "RuntimeError" containing "step limit"

  Scenario: Debug tracing reports statements
    Given a Prose program
      """
      set x to 1.
      print x.
      """
    When the program runs with debug tracing
    Then the trace contains "MutationStmt"

  Scenario: Entity graph stays bounded and indexed
    When 5 entities are registered with capacity 3
    Then it succeeds

  Scenario: Runtime version matches package metadata
    Then the runtime version matches its package metadata
