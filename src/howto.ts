// How to do each manoeuvre. One source for the map, the terminal, Telegram and Claude.
// Assumes a cruising yacht with a mainsail, a front sail and slab reefing. The boat's own setup always wins.
export type Move = 'tack' | 'gybe' | 'reef';
type Stage = { title: string; helm: string; crew: string; say?: string };
export type Guide = { name: string; what: string; when: string; danger: string; stages: Stage[]; wrong: string };

export const GUIDES: Record<Move, Guide> = {
  tack: {
    name: 'Tack',
    what: 'Turn the front of the boat through the wind, so the wind moves to the other side.',
    when: 'You are zigzagging toward the wind and it is time for the other side.',
    danger: 'The boom swings across. Keep heads low, and keep hands and feet clear of the ropes.',
    stages: [
      {
        title: 'Get ready',
        say: 'Ready to tack?',
        helm: 'Check the water you are turning into is clear. Keep good speed. Wait until everyone answers "Ready".',
        crew: 'Get the working jib sheet ready to run free. Put two turns of the other sheet on its winch.',
      },
      {
        title: 'Start the turn',
        say: 'Tacking!',
        helm: 'Turn smoothly toward the wind. Not a jerk, and not too slow.',
        crew: 'Hold the jib until its front edge starts to flap.',
      },
      {
        title: 'Bow crosses the wind',
        helm: 'Keep turning. Do not stop here.',
        crew: 'Let the old jib sheet go completely. Stay low while the boom crosses, then change sides.',
      },
      {
        title: 'Pull in the new side',
        helm: 'Slow the turn as you come onto the new heading.',
        crew: 'Pull the new jib sheet in quickly by hand, then use the winch.',
      },
      {
        title: 'Settle',
        helm: 'Steer the new heading and let the speed build.',
        crew: 'Do the final trim once the boat is moving well. Tidy the old sheet.',
      },
    ],
    wrong:
      'Stuck facing the wind? Hold the jib out on one side so the wind pushes the bow round. Once you are moving forward, trim in and carry on.',
  },
  gybe: {
    name: 'Gybe (jibe)',
    what: 'Turn the back of the boat through the wind, so the wind moves to the other side.',
    when: 'You are sailing away from the wind and need the other side.',
    danger:
      'The boom can cross with enough force to kill. Nobody stands in its path or near the mainsheet. In strong wind or big waves, go round the other way and tack instead.',
    stages: [
      {
        title: 'Get ready',
        say: 'Prepare to gybe!',
        helm: 'Check behind you and the side you are turning to. Hold a steady course with the wind behind one side. Wait for "Ready" from everyone.',
        crew: 'Clear the boom path. Lock the mainsheet traveller if you have one. If the boom is tied forward with a preventer, get it ready to release.',
      },
      {
        title: 'Turn a little downwind',
        helm: 'Turn slowly until the wind is almost straight behind. Do not let the stern cross the wind yet.',
        crew: 'Release the preventer only when the mainsheet is ready to pull.',
      },
      {
        title: 'Bring the boom to the middle',
        helm: 'Hold this course. Wait for the boom.',
        crew: 'Pull the mainsheet in until the boom is in the middle, then hold it on its winch or cleat. Never hold it with a hand alone.',
      },
      {
        title: 'Stern crosses the wind',
        say: 'Gybing!',
        helm: 'Turn slowly and smoothly through. Be ready to steer back, because the boat will try to swing toward the wind.',
        crew: 'Stay low. As soon as the sail fills on the new side, let the mainsheet out fast but under control.',
      },
      {
        title: 'Settle',
        helm: 'Steer the new heading and keep it steady.',
        crew: 'Move the jib to the new side and trim. Put the preventer back on if you use one.',
      },
    ],
    wrong: 'Boom about to cross before you are ready? Shout "Heads down!" and steer back to the old heading.',
  },
  reef: {
    name: 'Reef',
    what: 'Make the mainsail smaller, so the boat stays upright and easy to steer.',
    when: 'The wind or gusts pass your limit, or you are wondering whether to do it. Early is easier.',
    danger:
      'Lifejackets on and clip on before anyone goes to the mast. Keep clear of the boom, and keep hands away from loaded winches.',
    stages: [
      {
        title: 'Get ready',
        say: 'Ready to reef?',
        helm: 'Get clear water around you. If the wind is behind, turn up toward it gently. It will feel much windier, so warn everyone.',
        crew: 'Clip on. Find the halyard, the reef line and the vang. Pick first or second reef.',
      },
      {
        title: 'Take the power out',
        helm: 'Sail fairly close to the wind, with the jib still pulling so you can steer.',
        crew: 'Let off the vang, then ease the mainsheet until the mainsail flaps. Take up the topping lift so the boom cannot drop.',
      },
      {
        title: 'Lower to the mark',
        helm: 'Hold the course.',
        crew: 'Lower the halyard under control to the reef mark. Take the slack out of the reef line as the sail comes down.',
      },
      {
        title: 'Front corner first',
        helm: 'Hold the course.',
        crew: 'Secure the front reef ring at the mast end of the boom. Then tighten the halyard until the front edge is firm.',
      },
      {
        title: 'Back corner second',
        helm: 'Hold the course.',
        crew: 'Check the mainsheet and vang are still loose. Winch the reef line until the back reef ring is down at the boom and the bottom of the sail is flat.',
      },
      {
        title: 'Power back on',
        say: 'Reef is in!',
        helm: 'Go back to your heading once the sail is pulling.',
        crew: 'Ease the topping lift, pull in the mainsheet, then tighten the vang. Tie up the loose sail lightly. If the boat still leans hard, make the jib smaller too.',
      },
    ],
    wrong:
      'Sail stuck? Do not force the winch. Check the vang, the mainsheet and the halyard are free, then look up for a caught rope or batten. Some boats use one line for both corners: then steps 4 and 5 happen together.',
  },
};
export const WORDS: [string, string][] = [
  ['Bow / stern', 'Front / back of the boat'],
  ['Port / starboard', 'Left / right when you face forward'],
  ['Starboard tack', 'Sailing with the wind on your right'],
  ['Port tack', 'Sailing with the wind on your left'],
  ['Mainsail', 'The big sail behind the mast'],
  ['Jib or genoa', 'The front sail'],
  ['Boom', 'The heavy pole along the bottom of the mainsail'],
  ['Sheet', 'A rope that pulls a sail in or lets it out'],
  ['Halyard', 'The rope that raises a sail'],
  ['Vang or kicker', 'Pulls the boom down'],
  ['Topping lift', 'Holds the boom up'],
  ['Preventer', 'A rope that stops the boom crossing by accident'],
  ['Reef', 'Make the sail smaller'],
  ['Layline', 'The line where you can turn and sail straight to the mark'],
];
export function howToText(move: Move) {
  const g = GUIDES[move];
  return [
    `${g.name.toUpperCase()}: ${g.what}`,
    `⚠️ ${g.danger}`,
    ...g.stages.map(
      (s, i) => `\n${i + 1}. ${s.title}${s.say ? ` (say "${s.say}")` : ''}\n   Helm: ${s.helm}\n   Crew: ${s.crew}`,
    ),
    `\nIf it goes wrong: ${g.wrong}`,
    "Practise in light wind first. Follow your own boat's setup if it differs.",
  ].join('\n');
}
