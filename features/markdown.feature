Feature: Decorative markdown
  Markdown is ignored at parse time, except inside literal constructs.

  Scenario: Inline emphasis and HTML wrappers are ignored
    Given a Prose program
      """
      **print** "a".
      print *"b"*.
      print __"c"__.
      print _*"d"*_.
      print ~~"e"~~.
      **if** true
          *print* "phrase".
      <span>if true print "span phrase"</span>.
      """
    When the program runs
    Then the output is
      """
      a
      b
      c
      d
      e
      phrase
      span phrase
      """

  Scenario: Markdown links keep visible text
    Given a Prose program
      """
      [print](https://example.com) "linked".
      set x to "link".
      print [**x**](https://example.com/a_(b)).
      """
    When the program runs
    Then the output is
      """
      linked
      link
      """

  Scenario: Block comments, fences, and tables are skipped
    Given a Prose program
      """
      > print "ignored".
      # heading comment
      print "before".
      ```
      print "ignored too".
      ```
      | name | value |
      | --- | :---: |
      | print | "table ignored" |
      print "after".
      """
    When the program runs
    Then the output is
      """
      before
      after
      """

  Scenario: Literal strings and heredocs keep markdown characters
    Given a Prose program
      """
      print "**literal** <span>x</span> [a](b)".
      set msg to <<end
      **raw** <span>x</span>
      end
      print msg.
      """
    When the program runs
    Then the output contains "**literal** <span>x</span> [a](b)"
    And the output contains "**raw** <span>x</span>"

  Scenario: Brace block content keeps markdown characters
    Given a Prose program
      """
      to show a text
          print the text.
      using show parse {
          **raw** <span>x</span>
      }
      """
    When the program runs
    Then the output contains "**raw** <span>x</span>"

  Scenario: Pipe threading is not a markdown table
    Given a Prose program
      """
      "hello" | uppercase.
      print it.
      """
    When the program runs
    Then the output is "HELLO"

  Scenario: Inline markup preserves token columns
    Given a Prose program
      """
      **print** "hi".
      """
    When the source is tokenized
    Then the token "print" is at column 3

  Scenario: Markdown does not change arithmetic
    Given a Prose program
      """
      print 2 * 3.
      print 2*3*4.
      set my_var to 1.
      print my_var.
      """
    When the program runs
    Then the output is
      """
      6
      24
      1
      """
