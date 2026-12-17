Feature: Concurrent tasks, timers, events, and workers
  Async forms and structured cleanup behave the same in both runtimes.

  Scenario: Awaiting a plain value is a no-op
    Given a Prose program
      """
      print await 5.
      """
    When the program runs
    Then the output is "5"

  Scenario: Synchronous programs stay synchronous
    Given a Prose program
      """
      set x to 1.
      print x.
      """
    When the program runs
    Then the program was synchronous
    And the output is "1"

  Scenario: Programs with async forms use the async path
    Given a Prose program
      """
      wait 0.01 seconds.
      print "done".
      """
    When the program runs
    Then the program was asynchronous
    And the output is "done"

  Scenario: Start tasks run concurrently
    Given a Prose program
      """
      to fast
          wait 0.02 seconds.
          print "fast".
          return 1.
      to slow
          wait 0.06 seconds.
          print "slow".
          return 2.
      set a to start slow().
      set b to start fast().
      print await a.
      print await b.
      """
    When the program runs
    Then the output is
      """
      fast
      slow
      2
      1
      """

  Scenario: Together waits for unawaited tasks
    Given a Prose program
      """
      to one
          wait 0.02 seconds.
          print "one".
      to two
          wait 0.03 seconds.
          print "two".
      together
          set a to start one().
          set b to start two().
      print "done".
      """
    When the program runs
    Then the output is
      """
      one
      two
      done
      """

  Scenario: Together cancels siblings on failure
    Given a Prose program
      """
      to boom
          wait 0.01 seconds.
          return 1 / 0.
      to slow
          try
              wait 1 seconds.
          finally
              print "slow cleanup".
      try
          together
              set a to start boom().
              set b to start slow().
      catch the error into err
          print "caught".
      print "after".
      """
    When the program runs
    Then the output is
      """
      slow cleanup
      caught
      after
      """

  Scenario: Cancel waits for finally cleanup
    Given a Prose program
      """
      to slow
          try
              wait 1 seconds.
              return 1.
          finally
              print "cleanup".
      set job to start slow().
      wait 0.01 seconds.
      print cancel(job).
      print cancel(job).
      try
          print await job.
      catch the error into err
          print "caught".
      """
    When the program runs
    Then the output is
      """
      1
      0
      cleanup
      caught
      """

  Scenario: Cancelling a parent cancels its children
    Given a Prose program
      """
      to child
          wait 0.05 seconds.
          print "child done".
      to parent
          set c to start child().
          wait 1 seconds.
          return 0.
      set p to start parent().
      wait 0.01 seconds.
      cancel(p).
      wait 0.06 seconds.
      print "end".
      """
    When the program runs
    Then the output is "end"

  Scenario: Finally runs after return in async verbs
    Given a Prose program
      """
      to g
          try
              wait 0.01 seconds.
              return 2.
          finally
              print "async finally".
      print await g().
      """
    When the program runs
    Then the output is
      """
      async finally
      2
      """

  Scenario: Try finally without catch
    Given a Prose program
      """
      try
          wait 0.01 seconds.
          print "try".
      finally
          print "finally".
      """
    When the program runs
    Then the output is
      """
      try
      finally
      """

  Scenario: Async closure awaited by caller
    Given a Prose program
      """
      set later to given a text
          wait 0.01 seconds.
          return "hi " + the text.
      print await later("ada").
      """
    When the program runs
    Then the output is "hi ada"

  Scenario: Overloaded verbs dispatch across async and sync branches
    Given a Prose program
      """
      to compute a number
          wait 0.01 seconds.
          return the number + 1.
      to compute a text
          return the text followed by "!".
      print await compute(2).
      print await compute("abc").
      """
    When the program runs
    Then the output is
      """
      3
      abc!
      """

  Scenario: One-shot timer
    Given a Prose program
      """
      schedule 0.02 seconds
          print "tick".
      wait 0.05 seconds.
      print "end".
      """
    When the program runs
    Then the output is
      """
      tick
      end
      """

  Scenario: Repeating timer can be cancelled
    Given a Prose program
      """
      set count to 0.
      set t to schedule every 0.01 seconds
          increase count by 1.
      wait 0.06 seconds.
      print cancel(t).
      print cancel(t).
      set frozen to count.
      wait 0.03 seconds.
      print frozen is equal to count.
      print count is greater than 0.
      """
    When the program runs
    Then the output is
      """
      1
      0
      1
      1
      """

  Scenario: Events reach multiple listeners
    Given a Prose program
      """
      listen to ping given an event
          print "a " + the event.
      listen to ping given an event
          print "b " + the event.
      print await emit-event("ping", "x").
      """
    When the program runs
    Then the output is
      """
      a x
      b x
      2
      """

  Scenario: Events pass list payload across multiple handler slots
    Given a Prose program
      """
      list named payload exists.
      payload contains 8, 9.
      listen to "compute job" given a number using a number
          print the number times the using number.
      await emit-event("compute job", payload).
      """
    When the program runs
    Then the output is "72"

  Scenario: Possessive event names are normalized
    Given a Prose program
      """
      listen to button's click given an event
          print "click " + the event.
      await emit-event("Button Click", "go").
      """
    When the program runs
    Then the output is "click go"

  Scenario: Cancelled subscription stops receiving events
    Given a Prose program
      """
      set a to listen to ping given an event
          print "a " + the event.
      set b to listen to ping given an event
          print "b " + the event.
      print cancel(a).
      print cancel(a).
      await emit-event("ping", "x").
      """
    When the program runs
    Then the output is
      """
      1
      0
      b x
      """

  Scenario: Worker computes and returns a value
    Given a Prose program
      """
      worker compute a number
          return the number times 2.
      set job to start compute(21).
      print await job.
      """
    When the program runs
    Then the output is "42"

  Scenario: Worker accepts copied lists
    Given a Prose program
      """
      worker total a list
          return sum(the list).
      list named xs exists.
      xs contains 1, 2, 3.
      print await total(xs).
      """
    When the program runs
    Then the output is "6"

  Scenario: Worker cannot see outer variables
    Given a Prose program
      """
      set outer to 5.
      worker read-outer
          return outer.
      set job to start read-outer().
      print await job.
      """
    When the program runs
    Then it fails with "RuntimeError" containing "Variable \"outer\" does not exist"

  Scenario: Worker on main thread copies locals and prints
    Given a Prose program
      """
      worker announce a text
          return await on main thread
              print "worker said " + the text.
              return length(the text).
      print await announce("hello").
      """
    When the program runs
    Then the output is
      """
      worker said hello
      5
      """

  Scenario: Worker on main thread can emit events
    Given a Prose program
      """
      listen to ping given an event
          print "heard " + the event.
      worker ping-main
          set n to await on main thread
              print "from main".
              return await emit-event("ping", "worker").
          return n.
      print await ping-main().
      """
    When the program runs
    Then the output is
      """
      from main
      heard worker
      1
      """

  Scenario: Main-thread-only print in worker raises ThreadAffinityError
    Given a Prose program
      """
      worker bad
          print "bad".
          return 0.
      set job to start bad().
      print await job.
      """
    When the program runs
    Then it fails with "ThreadAffinityError" containing "main thread"

  Scenario: Main-thread-only listen in worker raises ThreadAffinityError
    Given a Prose program
      """
      worker bad
          set s to listen to ping given an event
              return the event.
          return 0.
      set job to start bad().
      print await job.
      """
    When the program runs
    Then it fails with "ThreadAffinityError" containing "main thread"

  Scenario: Main-thread-only emit in worker raises ThreadAffinityError
    Given a Prose program
      """
      worker bad
          await emit-event("ping", 1).
          return 0.
      set job to start bad().
      print await job.
      """
    When the program runs
    Then it fails with "ThreadAffinityError" containing "main thread"

  Scenario: On main thread runs inline on main and returns a block value
    Given a Prose program
      """
      set x to await on main thread
          return 5.
      print x.
      """
    When the program runs
    Then the output is "5"

  Scenario: On main thread without a bridge raises ThreadAffinityError
    Given a worker runtime without a main thread bridge
    Given a Prose program
      """
      set x to await on main thread
          return 1.
      """
    When the program runs
    Then it fails with "ThreadAffinityError" containing "bridge"

  Scenario: Worker error propagates as RuntimeError
    Given a Prose program
      """
      worker boom
          return 1 / 0.
      set job to start boom().
      print await job.
      """
    When the program runs
    Then it fails with "RuntimeError" containing "Division by zero"

  Scenario: Cancelling a worker task
    Given a Prose program
      """
      worker slow
          wait 2 seconds.
          return 1.
      set job to start slow().
      wait 0.01 seconds.
      print cancel(job).
      try
          print await job.
      catch the error into err
          print "cancelled".
      """
    When the program runs
    Then the output is
      """
      1
      cancelled
      """
