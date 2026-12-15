export const ASK_TOOLS = new Set([
  'AskUserQuestion',
  'ExitPlanMode',
  'ask_user_question',
  'exit_plan_mode',
  'request_user_input',
  'ask_question',
]);

// Native notifications, browser fallback and Fleet must agree on what needs a response.
export function isBlockingAskToolStart(ev) {
  if (ev?.type !== 'tool_start' || ev.tool === 'request_user_input_async') return false;
  // Antigravity records a plan-mode change in the meeting room. Grok asks at the desk.
  if (ev.tool === 'exit_plan_mode' && ev.room === 'meeting' && !ev.question) return false;
  return Boolean(ev.room === 'desk' || ev.question || ASK_TOOLS.has(ev.tool));
}
