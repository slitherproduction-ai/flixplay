import { Platform } from "react-native";
import { requestTvFocus } from "@/core/navigation/request-tv-focus";

jest.mock("react-native", () => ({ Platform: { OS: "android", isTV: true } }));

afterEach(() => { Platform.OS = "android"; Platform.isTV = true; });

test("TV posters request native View focus on every return, not TextInput focus", () => {
  const target = { focus: jest.fn(), setNativeProps: jest.fn() };
  requestTvFocus(target);
  requestTvFocus(target);
  expect(target.focus).not.toHaveBeenCalled();
  expect(target.setNativeProps.mock.calls).toEqual([
    [{ hasTVPreferredFocus: false }], [{ hasTVPreferredFocus: true }],
    [{ hasTVPreferredFocus: false }], [{ hasTVPreferredFocus: true }],
  ]);
});

test("touch devices keep their normal focus path", () => {
  Platform.isTV = false;
  const target = { focus: jest.fn(), setNativeProps: jest.fn() };
  requestTvFocus(target);
  expect(target.focus).toHaveBeenCalledTimes(1);
  expect(target.setNativeProps).not.toHaveBeenCalled();
});

test("unmounted targets are harmless", () => {
  expect(() => requestTvFocus(null)).not.toThrow();
});
