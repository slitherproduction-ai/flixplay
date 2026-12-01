import { beginTvFocusReturn, clearRememberedTvFocus, endTvFocusReturn, focusRememberedTvTarget, hasPendingTvFocusReturn, isTvFocusReturning, markTvFocusRestored, needsTvFocusRestore, prepareTvFocusReturn, registerTvFocusTarget, rememberTvFocus } from "@/core/navigation/tv-focus-memory";

test.each(["series-grid", "movies-grid"])("%s protects return before the poster mounts", scope => {
  jest.useFakeTimers();
  clearRememberedTvFocus(scope);
  rememberTvFocus(scope, "selected", 42);
  prepareTvFocusReturn(scope);
  endTvFocusReturn(scope); // blur cleanup must not discard the pending return
  expect(isTvFocusReturning(scope)).toBe(true);
  expect(focusRememberedTvTarget(scope)).toBe(false);
  expect(hasPendingTvFocusReturn(scope)).toBe(true);
  beginTvFocusReturn(scope);
  expect(hasPendingTvFocusReturn(scope)).toBe(false);
  const focus = jest.fn();
  const unregister = registerTvFocusTarget(scope, "selected", { focus });
  expect(focusRememberedTvTarget(scope)).toBe(true);
  expect(focus).toHaveBeenCalledTimes(1);
  markTvFocusRestored(scope);
  expect(needsTvFocusRestore(scope)).toBe(false);
  jest.advanceTimersByTime(1801);
  expect(isTvFocusReturning(scope)).toBe(false);
  unregister();clearRememberedTvFocus(scope);jest.useRealTimers();
});
