export interface Release {
  version: string;
  /** The day it went out. */
  date: string;
  added: string[];
  fixed: string[];
}

/** What changed, newest first, in words for learners. How to write these is in AGENTS.md, under Releases. */
export const RELEASES: Release[] = [
  {
    version: '0.11.0',
    date: '2026-12-31',
    added: [
      'In Classroom, tap a picture or word to highlight its part in a new word or character. You can revisit the parts under Words in your notebook.',
    ],
    fixed: [
      'Classroom now accepts answers that need more than one line. Press Enter for a new line, then choose Check.',
    ],
  },
  {
    version: '0.10.0',
    date: '2026-12-31',
    added: [
      'Teachers who can read your reports now see your practice history automatically. They can see when you practised, the time you logged and every attempt on assigned lessons and reviews.',
      'Earlier answers and offline practice sync when you open Lingua Ledger online on the device you used. You don’t need to send a report.',
      'Practice history is on by default for new teaching keys. You can revoke a teacher’s access in Settings → Teaching agents → Manage access, but you can’t unshare individual reports.',
    ],
    fixed: [
      'An open page could miss the notice that a new version was ready to use.',
    ],
  },
  {
    version: '0.9.0',
    date: '2026-12-30',
    added: [
      'Choose Review due in Classroom to practise vocabulary from several lessons without losing your place.',
      'When you’re signed in, Classroom logs time for lessons and reviews in your daily ledger. Starting an exercise pauses your other timer. Previews don’t count.',
    ],
    fixed: [
      'Classroom now shows your first unfinished lesson at the top, with finished lessons below.',
      'On small phones, Review day now fits on the screen and task names have more room.',
    ],
  },
  {
    version: '0.8.0',
    date: '2026-12-30',
    added: [
      'When your Classroom is empty, you can connect a teaching agent or learn how to make a lesson. The built-in lesson is gone, but you can still find your saved progress under Earlier lessons.',
      'Your teacher can send lessons straight to Classroom or schedule them for later. Drafts stay with your teacher. If publishing is off for an existing agent, choose Allow direct publishing in Settings under Teaching agents.',
    ],
    fixed: [],
  },
  {
    version: '0.7.0',
    date: '2026-12-30',
    added: [
      'Open Classroom to practise with just sound and pictures. Your teacher can introduce words, readings and hints as you go.',
      'When you connect a teacher in Settings, you can require your approval before they publish. Review drafts in Classroom. If the teacher edits a draft, you’ll need to approve it again.',
      'You can open a teacher’s link on your phone to replace their key and update their permissions.',
      'Your teacher can plan review exercises from the reports you share.',
    ],
    fixed: [],
  },
  {
    version: '0.6.0',
    date: '2026-12-29',
    added: [
      'Open Classroom to listen, pick pictures and write. In a supported browser, record and play back your voice. Pick up where you left off, even offline.',
      'Connect a teaching agent to make lessons, set practice goals or read reports you share.',
    ],
    fixed: ['Once you sign out, your ledger closes in other tabs in this browser, even if they’re offline.'],
  },
  {
    version: '0.5.0',
    date: '2026-12-25',
    added: [
      'Set goals for your practice time: daily, weekly, monthly or between two dates. Count all your practice, or choose a language, an activity or a tag.',
      'Pin a goal to keep it on your Practice page. Your first one is pinned for you. When you pause or switch in the main window after at least a minute, you see how far it moved.',
      'Look back can show only the activities and tags you pick, with the time you saved for each.',
      'When you add or edit practice, paste a YouTube link into an empty name to fill in the video\'s title. Some links to anime episodes work too.',
    ],
    fixed: [],
  },
  {
    version: '0.4.0',
    date: '2026-12-25',
    added: [
      'Settings has a What\'s new page, so you can see what changed in each version.',
    ],
    fixed: [
      'On Windows and Android, opening a second app you picked now asks straight away if you want to start a timer. Before, it sometimes never asked. If you press Start, the first timer stops at the moment you left its app, and you can still resume it.',
      'If you miss the question, it asks again the next time you open the app. Press Not now to keep it quiet until you have been away from that app for 5 minutes.',
      'On Android, it now waits until notifications are allowed before it asks.',
      'If a timer paused itself, you can press Resume before you go back to the app. It keeps running, and pauses again only if you do not go back.',
      'If you pick up a timer on another device, the first device no longer pauses it.',
      'On Windows, clicking the question to type a title no longer makes it disappear.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-24',
    added: [
      'There is an Android app. You can pause, resume and finish your timer from your notifications.',
      'On Android, pick the apps you learn with in Settings. Opening one asks if you want to start a timer, and the timer pauses after you leave.',
      'There is a new Mac app, and it is a much smaller download. Its mini timer floats over full screen apps.',
      'After your first visit, Lingua Ledger opens without internet. Your changes are kept on your device and sent when you are back online.',
      'The Windows, Mac and Android apps tell you when there is a new version, and can install it for you.',
    ],
    fixed: [],
  },
];
