// Added by Synchro on 2026-12-12: Vietnamese (vi) translations (GPL-3.0 section 5a; see NOTICE).
// Obsidian Prism — Vietnamese (vi) greeting pools for Sidebar Studio (vendor/sidebar-studio/state-machine.mjs)
// Standalone ESM module, same layout as greetings-tr.mjs, keeping state-machine.mjs within its size ratchet.
export const VI_GREETING_POOL = Object.freeze({
  withUser: Object.freeze([
    'Chào {user}!',
    '{user}, bạn đây rồi!',
    'Sẵn sàng khi bạn cần, {user}.',
    'Bạn đang nghĩ gì vậy, {user}?',
  ]),
  anonymous: Object.freeze([
    'Bạn đây rồi!',
    'Sẵn sàng khi bạn cần.',
    'Bạn đang nghĩ gì vậy?',
  ]),
});

export const VI_HERO_GREETING_POOL = Object.freeze({
  eyebrowWithUser: Object.freeze([
    'Chào {user}',
    'Xin chào, {user}',
    'Chào mừng trở lại, {user}',
  ]),
  eyebrowAnonymous: Object.freeze([
    'Xin chào',
    'Chào mừng trở lại',
    'Sẵn sàng khi bạn cần',
  ]),
  headlines: Object.freeze([
    'Chúng ta bắt đầu từ đâu?',
    'Hôm nay tôi có thể giúp gì cho bạn?',
    'Bạn muốn khám phá điều gì?',
  ]),
});
