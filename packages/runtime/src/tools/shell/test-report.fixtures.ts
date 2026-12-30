/** Reports as the runners print them, from one small invented suite: two failing tests and a passing one. */

export const NODE_REPORT = `▶ tint
  ✖ mixes two colours (0.708958ms)
  ✔ keeps white (0.179416ms)
✖ tint (1.836ms)
✖ reads a legend (0.088833ms)
ℹ tests 3
ℹ suites 1
ℹ pass 1
ℹ fail 2
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 112.06575

✖ failing tests:

test at test/tint.test.js:2:26
✖ mixes two colours (0.708958ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected

  + '#112233'
  - '#112234'
           ^

      at TestContext.<anonymous> (file:///work/tint/test/tint.test.js:2:65)
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: '#112233',
    expected: '#112234',
    operator: 'strictEqual',
    diff: 'simple'
  }

test at test/tint.test.js:3:1
✖ reads a legend (0.088833ms)
  Error: no legend
      at TestContext.<anonymous> (file:///work/tint/test/tint.test.js:3:38)
`;

export const VITEST_REPORT = ` RUN  v5.1.2 /work/vi

 ❯ test/tint.test.ts (3 tests | 2 failed) 4ms
   ❯ tint (2)
     × mixes two colours 3ms
   × reads a legend 0ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/tint.test.ts > tint > mixes two colours
AssertionError: expected '#112233' to be '#112234' // Object.is equality

Expected: "#112234"
Received: "#112233"

 ❯ test/tint.test.ts:2:78
      1| import { test, describe, expect } from "vitest";
      2| describe("tint", () => { test("mixes two colours", () => { expect("#11…
       |                                                                              ^
      3| test("reads a legend", () => { throw new Error("no legend"); });
      4|

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/2]⎯

 FAIL  test/tint.test.ts > reads a legend
Error: no legend
 ❯ test/tint.test.ts:3:38
      1| import { test, describe, expect } from "vitest";
      2| describe("tint", () => { test("mixes two colours", () => { expect("#11…
      3| test("reads a legend", () => { throw new Error("no legend"); });
       |                                      ^
      4|

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/2]⎯


 Test Files  1 failed (1)
      Tests  2 failed | 1 passed (3)
   Start at  16:07:47
   Duration  167ms (transform 48%, import 26%, tests 16%, worker 8%)
`;

export const PYTEST_REPORT = `============================= test session starts ==============================
platform darwin -- Python 3.15.2, pytest-7.4.4, pluggy-1.7.0
rootdir: /work/py
collected 3 items

test_tint.py F.F                                                         [100%]

=================================== FAILURES ===================================
___________________________________ test_mix ___________________________________

    def test_mix():
>       assert "#112233" == "#112234"
E       AssertionError: assert '#112233' == '#112234'
E         - #112234
E         ?       ^
E         + #112233
E         ?       ^

test_tint.py:2: AssertionError
_________________________________ test_legend __________________________________

    def test_legend():
>       raise ValueError("no legend")
E       ValueError: no legend

test_tint.py:6: ValueError
=========================== short test summary info ============================
FAILED test_tint.py::test_mix - AssertionError: assert '#112233' == '#112234'
FAILED test_tint.py::test_legend - ValueError: no legend
========================= 2 failed, 1 passed in 0.04s ==========================
`;

export const CARGO_REPORT = `   Compiling tint v0.1.0 (/work/cargo)
    Finished \`test\` profile [unoptimized + debuginfo] target(s) in 1.20s
     Running unittests src/lib.rs (target/debug/deps/tint-8ade903e86607c3e)

running 2 tests
test white ... ok
test mixes ... FAILED

failures:

---- mixes stdout ----

thread 'mixes' (157287699) panicked at src/lib.rs:2:14:
assertion \`left == right\` failed
  left: 1
 right: 2
note: run with \`RUST_BACKTRACE=1\` environment variable to display a backtrace


failures:
    mixes

test result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s

error: test failed, to rerun pass \`--lib\`
`;

export const GO_REPORT = `--- FAIL: TestMix (0.00s)
    tint_test.go:3: got 1, want 2
FAIL
FAIL	tint	0.316s
FAIL
`;

export const TAP_REPORT = `TAP version 13
# Subtest: tint
    # Subtest: mixes two colours
    not ok 1 - mixes two colours
      ---
      duration_ms: 0.686875
      type: 'test'
      location: '/work/tint/test/tint.test.js:2:26'
      failureType: 'testCodeFailure'
      error: |-
        Expected values to be strictly equal:
        + actual - expected

        + '#112233'
        - '#112234'
                 ^

      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected: '#112234'
      actual: '#112233'
      operator: 'strictEqual'
      stack: |-
        TestContext.<anonymous> (file:///work/tint/test/tint.test.js:2:65)
      ...
    # Subtest: keeps white
    ok 2 - keeps white
      ---
      duration_ms: 0.081291
      type: 'test'
      ...
    1..2
not ok 1 - tint
  ---
  duration_ms: 1.650125
  type: 'suite'
  location: '/work/tint/test/tint.test.js:2:1'
  failureType: 'subtestsFailed'
  error: '1 subtest failed'
  code: 'ERR_TEST_FAILURE'
  ...
# Subtest: reads a legend
not ok 2 - reads a legend
  ---
  duration_ms: 0.077583
  type: 'test'
  location: '/work/tint/test/tint.test.js:3:1'
  failureType: 'testCodeFailure'
  error: 'no legend'
  code: 'ERR_TEST_FAILURE'
  stack: |-
    TestContext.<anonymous> (file:///work/tint/test/tint.test.js:3:38)
  ...
1..2
# tests 3
# suites 1
# pass 1
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 112.428666
`;

/** The same suite before its code exists: the runner cannot load the test file. */
export const VITEST_UNLOADED_REPORT = ` ❯ test/tint.test.ts (0 test)

⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/tint.test.ts [ test/tint.test.ts ]
Error: Cannot find module '../src/tint' imported from /work/tint/test/tint.test.ts
 ❯ test/tint.test.ts:1:1
      1| import { mix } from "../src/tint";
       | ^
      2| import { expect, it } from "vitest";

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  no tests
   Start at  10:12:03
   Duration  136ms (worker 97%, environment 3%)
`;

export const PYTEST_UNLOADED_REPORT = `collected 1 item / 1 error

==================================== ERRORS ====================================
_________________________ ERROR collecting test_tint.py _________________________
ImportError while importing test module '/work/tint/test_tint.py'.
Hint: make sure your test modules/packages have valid Python names.
Traceback:
test_tint.py:1: in <module>
    from tint import mix
E   ModuleNotFoundError: No module named 'tint'
=========================== short test summary info ============================
ERROR test_tint.py
!!!!!!!!!!!!!!!!!!!! Interrupted: 1 error during collection !!!!!!!!!!!!!!!!!!!!
=============================== 1 error in 0.08s ===============================
`;

export const PYTEST_FIXTURE_REPORT = `test_tint.py E.                                                          [100%]

==================================== ERRORS ====================================
__________________________ ERROR at setup of test_mix __________________________

    @pytest.fixture
    def palette():
>       raise RuntimeError("no palette")
E       RuntimeError: no palette

test_tint.py:5: RuntimeError
=========================== short test summary info ============================
ERROR test_tint.py::test_mix - RuntimeError: no palette
========================== 1 passed, 1 error in 0.04s ==========================
`;
