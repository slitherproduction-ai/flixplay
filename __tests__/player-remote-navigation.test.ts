/// <reference types="node" />
import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import vm from 'vm';

const source = fs.readFileSync(path.join(__dirname, '../app/player.tsx'), 'utf8');
const hook = source.slice(source.indexOf('function usePlayerRemote('), source.indexOf('// ─── Pure helpers extracted'));
const context: any = { useCallback: (fn: unknown) => fn };
vm.createContext(context);
vm.runInContext(ts.transpileModule(hook, { compilerOptions: { target: ts.ScriptTarget.ES2018 } }).outputText, context);

test.each(['movies', 'episode', 'series'])('%s leaves UP to native navigation and seeks only on the timeline', contentType => {
  const p = { contentType, panel: null, uiLayer: 'osd', showControlsWithTimer: jest.fn(), focusTopControls: jest.fn(), isTimelineFocused: () => true, onTimelineStep: jest.fn() };
  const handle = context.usePlayerRemote(p);
  handle('up');
  expect(p.focusTopControls).not.toHaveBeenCalled();
  handle('left'); handle('right');
  expect(p.onTimelineStep.mock.calls).toEqual([[-1], [1]]);
  p.isTimelineFocused = () => false;
  handle('left');
  expect(p.onTimelineStep).toHaveBeenCalledTimes(2);
});

test('live TV retains the UP shortcut', () => {
  const p = { contentType: 'live', panel: null, uiLayer: 'osd', showControlsWithTimer: jest.fn(), focusTopControls: jest.fn() };
  context.usePlayerRemote(p)('up');
  expect(p.focusTopControls).toHaveBeenCalledTimes(1);
});
