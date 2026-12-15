import { useCallback, useEffect, useState } from 'preact/hooks';
import { DoorState, type Accessory } from './api';
import { confirmation, tapAction } from './accessory';
import { useApp } from './context';
import { usePoll } from './hooks';
import { updateBadge } from './badge';

/** Accessory list with polling and optimistic changes. Polls faster while a door is moving. */
export function useAccessories() {
  const { api, fail, ask } = useApp();
  const [live, setLive] = useState(false);
  const moving = (list?: Accessory[]) =>
    !!list?.some((a) => a.type === 'GarageDoorOpener' &&
      (a.values.CurrentDoorState === DoorState.OPENING || a.values.CurrentDoorState === DoorState.CLOSING));

  const poll = usePoll(async () => {
    const list = await api.accessories();
    updateBadge(list);
    return list;
  }, live ? 20000 : 4000, fail); // with a live connection, checking is only a safety net
  const fast = usePoll(async () => (moving(poll.data) ? api.accessories() : undefined), 1500);
  const list = fast.data && moving(poll.data) ? fast.data : poll.data;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Changes often come in groups, so wait a moment and load them together.
    const stop = api.watchAccessories(() => { clearTimeout(timer); timer = setTimeout(() => { if (!document.hidden) poll.reload(); }, 200); }, setLive);
    return () => { clearTimeout(timer); stop(); };
  }, [api, poll.reload]);

  const set = useCallback(async (a: Accessory, characteristic: string, value: unknown) => {
    const question = confirmation(a, characteristic, value);
    if (question && !(await ask(question))) return;
    // Show the change straight away, then confirm with the server.
    poll.setData((cur) => cur?.map((x) => {
      if (x.parts?.some((p) => p.id === a.id)) return { ...x, parts: x.parts.map((p) => (p.id === a.id ? { ...p, values: { ...p.values, [characteristic]: value } } : p)) };
      if (x.id !== a.id) return x;
      const values = { ...x.values, [characteristic]: value };
      if (characteristic === 'TargetDoorState') values.CurrentDoorState = value === DoorState.OPEN ? DoorState.OPENING : DoorState.CLOSING;
      if (characteristic === 'LockTargetState') values.LockCurrentState = value;
      return { ...x, values };
    }));
    try {
      await api.setValue(a.id, characteristic, value);
    } catch (e) {
      fail(e);
    }
    poll.reload();
  }, [api, fail, ask, poll.reload, poll.setData]);

  const tap = useCallback((a: Accessory) => {
    const action = tapAction(a);
    if (action) set(a, action.characteristic, action.value);
  }, [set]);

  return { list, error: poll.error, set, tap, reload: poll.reload };
}
