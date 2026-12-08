export const goals = {
  photo: { zh: "带相机", en: "Bring the camera", missing: "还不能拍照，记得带上相机。" },
  rain: { zh: "能避雨", en: "Stay dry", missing: "还缺避雨的装备。" },
  wind: { zh: "能挡风", en: "Block the wind", missing: "还缺挡风的装备。" },
  water: { zh: "带水", en: "Bring water", missing: "还没带饮水。" },
  notes: { zh: "能记路线", en: "Take notes", missing: "还缺可以记路线的东西。" }
};

export const gear = {
  jacket: { zh: "防风外套", en: "Windbreaker", slots: 2, goals: ["wind"], wearable: true, tile: [0, 0], description: ["挡风。可以穿在身上，腾出包里的空间。", "Blocks wind. Wear it to free up room in the bag."] },
  umbrella: { zh: "折叠伞", en: "Folding umbrella", slots: 1, goals: ["rain"], tile: [1, 0], description: ["下雨时撑开，一格就够放。", "Folds down to a single slot and keeps you dry."] },
  camera: { zh: "便携相机", en: "Compact camera", slots: 2, goals: ["photo"], tile: [2, 0], description: ["用它在江边拍下这趟旅行的第一张照片。", "Use it to capture the first photograph of your trip."] },
  shell: { zh: "连帽风雨衣", en: "Packable rain shell", slots: 2, goals: ["rain", "wind"], wearable: true, tile: [0, 1], description: ["连帽外壳挡风也挡雨。一件能做外套和伞的两件事。", "The hooded shell blocks wind and rain. One piece does both jobs."] },
  notebook: { zh: "口袋笔记本", en: "Pocket notebook", slots: 1, goals: ["notes"], tile: [1, 1], description: ["路过岔路口时，可以记下你的路线。", "Jot down the route when you reach a fork in the trail."] },
  bottle: { zh: "保温水壶", en: "Insulated bottle", slots: 1, goals: ["water"], tile: [2, 1], description: ["走累了可以停下来喝口水。", "Take a sip when you stop for a break."] }
};

export const scenes = {
  river: {
    title: ["周末去江边", "A weekend by the river"],
    arrival: ["到了江边。", "You made it to the river."],
    backdrop: "/assets/packing/river.png",
    postcard: "/assets/packing/postcard.png",
    slots: 4, goals: ["photo", "rain", "wind"]
  },
  ridge: {
    title: ["清晨上山脊", "A morning on the ridge"],
    arrival: ["到了山脊。", "You made it to the ridge."],
    backdrop: "/assets/packing/ridge.png",
    slots: 3, goals: ["water", "notes", "wind"]
  }
};

export const demoActivityId = "last_slot_demo";

export function starterLevel(scene = "river") {
  const { slots, goals: required } = scenes[scene];
  return { scene, slots, goals: [...required], items: Object.keys(gear) };
}

export function assessPacking(level, loadout) {
  const packed = loadout?.packed;
  const worn = loadout?.worn ?? null;
  if (!Array.isArray(packed) || packed.length > level.items.length ||
      new Set(packed).size !== packed.length || packed.some(id => !level.items.includes(id)) ||
      (worn !== null && (!level.items.includes(worn) || !gear[worn].wearable || packed.includes(worn)))) {
    return { valid: false, ready: false };
  }
  const carried = worn === null ? packed : [...packed, worn];
  const filled = packed.reduce((sum, id) => sum + gear[id].slots, 0);
  const covered = new Set(carried.flatMap(id => gear[id].goals));
  const missing = level.goals.filter(goal => !covered.has(goal));
  return { valid: true, ready: filled <= level.slots && missing.length === 0, filled, missing, carried };
}

export function solvePacking(level) {
  const options = [null, ...level.items.filter(id => gear[id].wearable)];
  const solutions = [];
  let minimumSlots = Infinity;
  for (const worn of options) {
    const candidates = level.items.filter(id => id !== worn);
    for (let mask = 0; mask < 2 ** candidates.length; mask += 1) {
      const packed = candidates.filter((_, index) => mask & 2 ** index);
      const loadout = { packed, worn };
      const result = assessPacking(level, loadout);
      if (result.missing.length) continue;
      minimumSlots = Math.min(result.filled, minimumSlots);
      if (!result.ready) continue;
      // Optional extras do not inflate the number of solutions shown to operators.
      if (result.carried.some(id => assessPacking(level, {
        packed: packed.filter(candidate => candidate !== id), worn: id === worn ? null : worn
      }).ready)) continue;
      solutions.push(loadout);
    }
  }
  return { solutions, minimumSlots };
}
