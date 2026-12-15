import { fleetView, observeFleet } from '../../public/js/fleet-events.js';
import { dispatchNativeNotification } from '../system-notify.mjs';

// One opt-in loop on the viewer, independent of browser filters, tabs and background throttling.
// Only fixed strings and a count reach the OS. Nothing is written to a source machine.
export function createFleetAlerts(read, notifier) {
  const supported = notifier.status().supported;
  let timer, state;

  async function poll(current) {
    if (current.busy) return;
    current.busy = true;
    try {
      const { machines } = read();
      const { sources, rows } = fleetView(machines, 0);
      const now = Date.now();
      if (now - current.at >= 10000 || now < current.at) current.previous = null;
      current.at = now;
      // Local native ask alerts already cover this machine when configured.
      const local = notifier.enabled && notifier.categories.has('ask') && notifier.nativeOk !== false;
      let count = 0;
      current.previous = observeFleet(current.previous, sources, rows, (row, change) => {
        if (change === row.wait && !(local && row.machine === machines[0].id)) count++;
      });
      if (!count) return;
      const body = current.ko
        ? `새 요청 ${count}건이 응답을 기다립니다. 기기 전체에서 확인하세요.`
        : count === 1 ? 'One new request needs your attention. Open Fleet to review.'
          : `${count} new requests need your attention. Open Fleet to review.`;
      const result = await dispatchNativeNotification({
        title: 'Office Sim', subtitle: current.ko ? '기기 전체' : 'Fleet', body, sound: 'Submarine',
      }, notifier);
      current.failed = !result.ok;
    } catch {
      current.previous = null;
      current.failed = true;
    } finally {
      current.busy = false;
    }
  }

  function configure(enabled, lang) {
    if (!supported || !!state === enabled) return;
    if (!enabled) {
      clearInterval(timer);
      state = null;
      return;
    }
    state = { ko: lang === 'ko', failed: false };
    void poll(state); // Quiet baseline even if the viewer is already showing waits.
    timer = setInterval(poll, 2000, state);
    timer.unref();
  }

  return {
    configure,
    status: () => supported ? { enabled: !!state, failed: !!state?.failed } : undefined,
  };
}
