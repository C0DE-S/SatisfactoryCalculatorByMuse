/* ================= building costs =================
   What placing one machine takes, as item id -> amount.
   Values: SatisfactoryTools' 1.0 data (recipes marked
   forBuilding in data/data1.0.json). The portable miner is
   the one part made by hand, the somersloop the one found. */
var PORTABLE_MINER = "portable_miner", SOMERSLOOP = "somersloop";
var BUILD_COSTS = {
  smelter: { iron_rod: 5, wire: 8 },
  constructor: { reinforced_iron_plate: 2, cable: 8 },
  assembler: { reinforced_iron_plate: 8, rotor: 4, cable: 10 },
  manufacturer: { motor: 10, modular_frame: 20, plastic: 50, cable: 50 },
  foundry: { modular_frame: 10, rotor: 10, concrete: 20 },
  refinery: { motor: 10, encased_industrial_beam: 10, steel_pipe: 30, copper_sheet: 20 },
  blender: { computer: 10, heavy_modular_frame: 10, motor: 20, aluminum_casing: 50 },
  packager: { steel_beam: 20, rubber: 10, plastic: 10 },
  particle_accelerator: { turbo_motor: 10, supercomputer: 10, fused_modular_frame: 25, cooling_system: 50, quickwire: 500 },
  converter: { fused_modular_frame: 10, cooling_system: 25, radio_control_unit: 50, sam_fluctuator: 100 },
  quantum_encoder: { turbo_motor: 20, supercomputer: 20, cooling_system: 50, time_crystal: 50, ficsite_trigon: 100 },
  biomass_burner: { iron_plate: 15, iron_rod: 15, wire: 25 },
  coal_generator: { reinforced_iron_plate: 20, rotor: 10, cable: 30 },
  fuel_generator: { motor: 15, encased_industrial_beam: 15, copper_sheet: 30, rubber: 50, quickwire: 50 },
  geothermal_generator: { motor: 10, modular_frame: 25, high_speed_connector: 25, copper_sheet: 50, wire: 250 },
  alien_power_augmenter: { somersloop: 10, sam_fluctuator: 50, cable: 100, encased_industrial_beam: 50, motor: 25, computer: 10 },
  nuclear_power_plant: { supercomputer: 10, heavy_modular_frame: 25, alclad_aluminum_sheet: 100, cable: 200, concrete: 250 },
  /* satisfactory.wiki.gg, one page per building */
  storage: { iron_plate: 10, iron_rod: 10 },
  industrial_storage: { steel_beam: 20, steel_pipe: 20 },
  fluid_buffer: { copper_sheet: 10, modular_frame: 5 },
  industrial_fluid_buffer: { encased_industrial_beam: 5, copper_sheet: 10, plastic: 25 },
  power_storage: { encased_industrial_beam: 5, modular_frame: 10, wire: 100 },
  miner1: { portable_miner: 1, iron_plate: 10, concrete: 10 },
  miner2: { portable_miner: 2, encased_industrial_beam: 10, steel_pipe: 20, modular_frame: 10 },
  miner3: { portable_miner: 3, steel_pipe: 50, supercomputer: 5, fused_modular_frame: 10, turbo_motor: 3 },
  oil: { motor: 15, encased_industrial_beam: 20, cable: 60 },
  water: { copper_sheet: 20, reinforced_iron_plate: 10, rotor: 10 },
  nitrogen: { steel_beam: 10, aluminum_casing: 10 },
  pressurizer: { radio_control_unit: 10, heavy_modular_frame: 25, motor: 50, alclad_aluminum_sheet: 50, rubber: 100 }
};
