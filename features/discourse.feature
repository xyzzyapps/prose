Feature: Discourse and entities
  Anaphora, named lists, verb results, and entity properties resolve consistently.

  Scenario: It and the number
    Given a Prose program
      """
      set n to 42.
      print it.
      print the number.
      """
    When the program runs
    Then the output is
      """
      42
      42
      """

  Scenario: Interpolate it
    Given a Prose program
      """
      set n to 7.
      print "x=${it}".
      """
    When the program runs
    Then the output is "x=7"

  Scenario: Entity graph resolves active admin
    Given a Prose program
      """
      set u1 to dictionary of type is "user" and status is "active" and role is "admin" and name is "Alice" and balance is 10.
      print name of the active admin.
      call the active admin the current client.
      set the current client's balance to 250.
      print balance of u1.
      """
    When the program runs
    Then the output is
      """
      Alice
      250
      """

  Scenario: Named list ordinals
    Given a Prose program
      """
      a list named admins exists.
      admins contains dictionary of type is "user" and role is "admin" and name is "Ada".
      admins contains dictionary of type is "user" and role is "admin" and name is "Bob".
      admins contains dictionary of type is "user" and role is "admin" and name is "Cara".
      print the name of the first admin.
      print the name of the third admin.
      print the name of the last admin.
      """
    When the program runs
    Then the output is
      """
      Ada
      Cara
      Cara
      """

  Scenario: Split result nouns
    Given a Prose program
      """
      split("a/b", "/").
      print the first splitted value and the second splitted value.
      print the first split.
      print the second split.
      """
    When the program runs
    Then the output is
      """
      a b
      a
      b
      """

  Scenario: Keep fills those and others
    Given a Prose program
      """
      a list named scores exists.
      scores contains 1, 8, and 2.
      keep scores where each > 5.
      print those.
      print others.
      """
    When the program runs
    Then the output is
      """
      [8]
      [1, 2]
      """

  Scenario: Entity properties use possessive and dot forms
    Given a Prose program
      """
      a user named ada exists.
      set ada's age to 36.
      print ada.age.
      print ada's age.
      """
    When the program runs
    Then the output is
      """
      36
      36
      """

  Scenario: Here resolves to the current directory
    Given a Prose program
      """
      print length(here) is greater than 0.
      """
    When the program runs
    Then the output is "1"

  Scenario: Alias last word matches type
    Given a Prose program
      """
      set u1 to dictionary of type is "user" and name is "Al".
      call u1 the current client.
      to settle a client
          print the client's name.
      settle the current client.
      """
    When the program runs
    Then the output is "Al"

  Scenario: Active admin aliases and entity graph
    Given a Prose program
      """
      set u1 to dictionary of type is "user" and status is "active" and role is "admin" and name is "Alice" and balance is 10.
      print the name of the active admin.
      call the active admin the current client.
      set the current client's balance to 250.
      print balance of u1.
      """
    When the program runs
    Then the output is
      """
      Alice
      250
      """

  Scenario: Third admin from entity graph without a named list
    Given a Prose program
      """
      set a1 to dictionary of role is "admin" and name is "Ada".
      set a2 to dictionary of role is "admin" and name is "Bob".
      set a3 to dictionary of role is "admin" and name is "Cara".
      print the name of the third admin.
      """
    When the program runs
    Then the output is "Cara"

  Scenario: Watcher fires for nested verb assignment
    Given a Prose program
      """
      a number named x exists.
      whenever x changes
          print "changed".
      to bump
          increase x by 1.
      bump.
      """
    When the program runs
    Then the output is "changed"

  Scenario: Watcher fires only on actual change
    Given a Prose program
      """
      set x to 1.
      whenever x changes
          print "changed".
      set x to 1.
      set x to 2.
      """
    When the program runs
    Then the output is "changed"

  Scenario: Entity property watcher fires only on change
    Given a Prose program
      """
      a user named u exists.
      set u's age to 1.
      whenever u's age changes
          print "changed".
      set u's age to 1.
      set u's age to 2.
      """
    When the program runs
    Then the output is "changed"

  Scenario: Dictionary entry watcher fires on change
    Given a Prose program
      """
      a dictionary named d exists.
      inside d, "k" maps to 1.
      whenever d's k changes
          print "changed".
      inside d, "k" maps to 2.
      """
    When the program runs
    Then the output is "changed"

  Scenario: Discourse split result nouns
    Given a Prose program
      """
      split("a/b", "/").
      print the first splitted value and the second splitted value.
      """
    When the program runs
    Then the output is "a b"
