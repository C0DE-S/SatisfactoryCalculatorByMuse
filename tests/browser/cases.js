"use strict";
// 配置図のテストで使う工場の条件。形の違う図が出るように選んでいる。
const ore = (pure, normal = 0, impure = 0) => ({ pure, normal, impure });

module.exports = {
  "1工程だけの小さな工場": { targets: [{ id: "iron_plate", rate: 20 }] },
  "合流と分岐のある工場": { targets: [{ id: "motor", rate: 20 }] },
  "並行ラインと折り返しのある大きな工場": { targets: [{ id: "heavy_modular_frame", rate: 10 }] },
  "低いティアでベルトの上限が小さい工場": { targets: [{ id: "reinforced_iron_plate", rate: 30 }], tier: 2 },
  "液体と余剰のある工場": { targets: [{ id: "plastic", rate: 300 }], tier: 6 },
  "目標が複数の工場": { targets: [{ id: "computer", rate: 5 }, { id: "rotor", rate: 30 }] },
  "ノード限界でレシピを併用する工場": {
    targets: [{ id: "computer", rate: 1 }], mode: "limit", ocCap: 2.5, useUnacquiredAlt: true,
    nodeSpec: { iron_ore: ore(1), copper_ore: ore(1), crude_oil: ore(1), water: { count: 5 }, coal: ore(0, 1), limestone: ore(1) }
  },
  "循環のある工場": { targets: [{ id: "aluminum_ingot", rate: 120 }] },
  "列のすき間が狭い工場": { targets: [{ id: "circuit_board", rate: 7 }] },
  "列のすき間が名札より狭い工場": { targets: [{ id: "sam_fluctuator", rate: 7 }] },
  "終盤品目の長い工場": { targets: [{ id: "supercomputer", rate: 2 }] },
  "機械を横に並べて2本で送り出す工場": { targets: [{ id: "encased_industrial_beam", rate: 6 }], tier: 1 }
};
