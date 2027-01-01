/* ================= power generation =================
   What a fuel gives is its energy over the time it burns:
   MW x 60 / MJ is one generator's fuel per minute. A
   generator's output and its fuel, water and waste all grow
   linearly with its clock (no 1.321928 curve), so any clock
   gives the same MW from the same fuel. mj is per item or
   per m3, water per generator per minute at 100%, waste per
   fuel item, tier the earliest milestone tier at which the
   fuel can be made in quantity. Values: FactorioLab's
   game 1.2 data and SatisfactoryTools' 1.0 data, which agree */
var GENERATORS = {
  biomass: { ja: "バイオマス・バーナー", icon: "biomass_burner", mw: 30, water: 0, tier: 0 },
  coal: { ja: "石炭発電機", icon: "coal_generator", mw: 75, water: 45, tier: 3 },
  fuel: { ja: "燃料式発電機", icon: "fuel_generator", mw: 250, water: 0, tier: 5 },
  nuclear: { ja: "原子力発電所", icon: "nuclear_plant", mw: 2500, water: 240, tier: 8 }
};
var POWER_FUELS = [
  { id: "coal", gen: "coal", mj: 300, tier: 3 },
  { id: "compacted_coal", gen: "coal", mj: 630, tier: 3 },
  { id: "petroleum_coke", gen: "coal", mj: 180, tier: 5 },
  { id: "fuel", gen: "fuel", mj: 750, tier: 5 },
  { id: "turbofuel", gen: "fuel", mj: 2000, tier: 5 },
  { id: "rocket_fuel", gen: "fuel", mj: 3600, tier: 8 },
  { id: "ionized_fuel", gen: "fuel", mj: 5000, tier: 9 },
  { id: "uranium_fuel_rod", gen: "nuclear", mj: 750000, tier: 8, waste: "uranium_waste", wastePer: 50 },
  { id: "plutonium_fuel_rod", gen: "nuclear", mj: 1500000, tier: 8, waste: "plutonium_waste", wastePer: 10 },
  { id: "ficsonium_fuel_rod", gen: "nuclear", mj: 150000, tier: 9 },
  { id: "biomass", gen: "biomass", mj: 180, tier: 0, biomass: 1 },
  { id: "solid_biofuel", gen: "biomass", mj: 450, tier: 2, biomass: 2 },
  { id: "liquid_biofuel", gen: "fuel", mj: 750, tier: 5, biomass: 3 }
];
/* a fuel's biomass field is the biomass one of it takes; the
   plan makes that from leaves, and these are the other things
   it can be made from (items per biomass) */
var BIOMASS_SOURCES = [{ ja: "葉", per: 2 }, { ja: "木", per: 0.2 },
  { ja: "菌糸", per: 0.1 }, { ja: "エイリアンのタンパク質", per: 0.01 }];
/* geothermal generators burn nothing and cannot be clocked:
   each swings between half and one and a half times its
   average over a minute. count is how many geysers the map
   has, storage the power storages that carry one through its
   low half. Values: satisfactory.wiki.gg/wiki/Geothermal_Generator */
var GEYSERS = [
  { key: "impure", ja: "低純度", mw: 100, count: 9, storage: 0.5 },
  { key: "normal", ja: "中純度", mw: 200, count: 13, storage: 1 },
  { key: "pure", ja: "高純度", mw: 400, count: 9, storage: 2 }
];
/* alien power augmenters: each gives its own MW and raises all
   that the grid's generators give, itself included, by a share
   (the shares add up), a larger one while it is fed alien power
   matrices. A save holds somersloops for max of them. Values:
   satisfactory.wiki.gg/wiki/Alien_Power_Augmenter */
var AUGMENTER = { ja: "異星の増幅装置", mw: 500, max: 10, feed: 5, kinds: [
  { key: "plain", ja: "なし", boost: 0.1 },
  { key: "fed", ja: "あり", boost: 0.3 }
] };
