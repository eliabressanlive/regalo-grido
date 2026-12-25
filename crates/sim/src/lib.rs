//! Core di simulazione. Lo stesso WASM gira sul server (autorità) e sul client (predizione e pose).
//!
//! Tutto lo stato sta in `World`, a dimensione fissa: nessuna allocazione dopo l'avvio.
//! JavaScript legge e scrive i campi con viste tipizzate; gli scostamenti li chiede a `offset`,
//! con lo stesso ordine di `FIELDS` in packages/sim/sim.ts.

mod anim;
mod brinati;
mod enemy;
mod foe_data;
mod grenade;
mod nav;
mod player;
mod ray;
mod site;

use std::cell::UnsafeCell;
use std::mem::offset_of;

pub const MAX_PLAYERS: usize = 10;
pub const MAX_ENEMIES: usize = 64;
pub const MAX_BOXES: usize = 768;
pub const MAX_OPENINGS: usize = 32;
pub const MAX_RACKS: usize = 16;
pub const MAX_WEAPONS: usize = 16;
pub const MAX_ZONES: usize = 8;
pub const MAX_ROOMS: usize = 40;
pub const MAX_GATES: usize = 32;
pub const MAX_POINTS: usize = 32;
pub const MAX_GIFTS: usize = 20;
pub const MAX_NAVES: usize = 4;
pub const MAX_DROPS: usize = 4;
pub const MAX_WEAPON_DROPS: usize = 16;
pub const WEAPON_DROP_TTL: f32 = 30.0;
pub const MAX_GRENADES: usize = 8;
/// Altezza di un piano.
pub const FLOOR: f32 = 4.0;
pub const MAX_EVENTS: usize = 256;
pub const MAX_SHOTS: usize = 16;
pub const HISTORY: usize = 32;
pub const PANELS: u32 = 5;
pub const DT: f32 = 1.0 / 60.0;
pub const EYE: f32 = 1.65;
/// Occhi da accovacciato e in scivolata.
pub const EYE_CROUCH: f32 = 1.05;
pub const EYE_SLIDE: f32 = 0.90;
/// Occhi di chi è a terra.
pub const EYE_DOWN: f32 = 0.6;

pub mod btn {
    pub const FWD: u32 = 1;
    pub const BACK: u32 = 2;
    pub const LEFT: u32 = 4;
    pub const RIGHT: u32 = 8;
    pub const SPRINT: u32 = 16;
    pub const FIRE: u32 = 32;
    pub const AIM: u32 = 64;
    pub const RELOAD: u32 = 128;
    pub const USE: u32 = 256;
    pub const MELEE: u32 = 512;
    pub const SWAP: u32 = 1024;
    pub const JUMP: u32 = 2048;
    pub const GRENADE: u32 = 4096;
    pub const CROUCH: u32 = 8192;
}

pub mod phase {
    pub const IDLE: u32 = 0;
    pub const PAUSE: u32 = 1;
    pub const WAVE: u32 = 2;
    pub const OVER: u32 = 3;
}

/// Modalità di gioco (`Match::mode`).
pub mod mode {
    pub const BRINATI: u32 = 0;
    pub const DEATHMATCH: u32 = 1;
    pub const TEAM_DEATHMATCH: u32 = 2;
    /// Gioco delle armi: tutti contro tutti, ogni uccisione dà l'arma dopo della scala.
    pub const GUN_GAME: u32 = 3;
    /// Giocatori contro giocatori: tutte tranne Brinati.
    #[inline]
    pub const fn is_dm(m: u32) -> bool {
        m == DEATHMATCH || m == TEAM_DEATHMATCH || m == GUN_GAME
    }
}

/// Due giocatori sono alleati (stesso slot o stessa squadra in Deathmatch a squadre).
#[inline]
pub(crate) fn is_ally(w: &World, a: usize, b: usize) -> bool {
    a < MAX_PLAYERS && b < MAX_PLAYERS && (a == b || (w.m.mode == mode::TEAM_DEATHMATCH && w.players[a].team == w.players[b].team))
}

/// Condizione di un giocatore (`Player::alive`).
pub mod life {
    pub const DEAD: u32 = 0;
    pub const UP: u32 = 1;
    /// A terra: spara, non si muove, i Brinati lo ignorano.
    pub const DOWN: u32 = 2;
}

/// Categorie dei nemici.
pub mod kind {
    pub const BRINATO: u32 = 0;
    pub const FOLATA: u32 = 1;
    pub const ZAMPOGNARO: u32 = 2;
}

/// Tipi di drop (stile CoD Zombies).
pub mod drop {
    pub const NONE: u32 = 0;
    pub const INSTA: u32 = 1;
    pub const AMMO: u32 = 2;
    pub const DOUBLE: u32 = 3;
}

/// Stati di un nemico.
pub mod st {
    pub const FREE: u32 = 0;
    pub const OUTSIDE: u32 = 1;
    pub const TEAR: u32 = 2;
    pub const CLIMB: u32 = 3;
    pub const CHASE: u32 = 4;
    pub const WINDUP: u32 = 5;
    pub const RECOVER: u32 = 6;
    /// Cade da un lucernario.
    pub const DROP: u32 = 7;
    /// Balzo/affondo della Folata.
    pub const LUNGE: u32 = 8;
    /// Zampognaro che suona e potenzia i vicini.
    pub const CHANT: u32 = 9;
}

/// Eventi per suoni, effetti e conferme. `a` e `b` dipendono dal tipo.
pub mod ev {
    pub const SHOT: u32 = 1; // a giocatore, b arma
    pub const HIT: u32 = 2; // a giocatore, b: bit 0 testa, bit 1 uccisione
    pub const HURT: u32 = 3; // a giocatore, b vita rimasta
    pub const TORN: u32 = 4; // a ingresso, b pannelli rimasti
    pub const FIXED: u32 = 5; // a ingresso, b giocatore
    pub const WAVE: u32 = 6; // a ondata
    pub const CLEAR: u32 = 7; // a ondata finita
    pub const DEAD: u32 = 8; // a giocatore
    pub const OVER: u32 = 9; // a ondata
    pub const WINDUP: u32 = 10; // a nemico
    pub const BUY: u32 = 11; // a giocatore, b arma
    pub const MELEE: u32 = 12; // a giocatore, b colpito
    pub const DENY: u32 = 13; // a giocatore: mancano kWh
    pub const DOWN: u32 = 14; // a giocatore, b: 1 se si rialza da solo
    pub const UP: u32 = 15; // a giocatore, b: chi lo ha rialzato, o 255
    pub const OPEN: u32 = 16; // a zona, b giocatore
    pub const PAID: u32 = 17; // a giocatore, b kWh che mancano alla scala
    pub const GLASS: u32 = 18; // a varco: il pannello crepato cede
    pub const POWER: u32 = 19; // a zona, b: bit 0 accesa, poi chi, o 255
    pub const GRID: u32 = 20; // a giocatore: quadro generale attivato
    pub const STORM: u32 = 21; // a: 0 preavviso, 1 comincia, 2 finisce
    pub const GIFT: u32 = 22; // a giocatore: apre il pacco
    pub const TAKE: u32 = 23; // a giocatore, b arma
    pub const BADGE: u32 = 24; // a giocatore, b badge
    pub const TRAP: u32 = 25; // a trappola, b giocatore
    pub const SKY: u32 = 27; // a ingresso: un lucernario cede
    pub const REFUSE: u32 = 28; // a giocatore, b motivo (site::why)
    pub const CHANT: u32 = 29; // a nemico: lo Zampognaro suona
    pub const THROW: u32 = 30; // a giocatore: lancia una granata
    pub const BOUNCE: u32 = 31; // a slot granata: rimbalza
    pub const BOOM: u32 = 32; // a giocatore: esplosione
    pub const INVERTER: u32 = 33; // a giocatore: inverter FV attivato (Ala ovest)
    pub const DROP_SPAWN: u32 = 34; // a tipo drop (1..3)
    pub const DROP_TAKE: u32 = 35; // a giocatore, b tipo drop (1..3)
    pub const SNOC_START: u32 = 36; // a giocatore, b arma: inserita nella SNOCUTRICE
    pub const SNOC_READY: u32 = 37; // a giocatore, b arma: pronta per il ritiro
    pub const SNOC_TAKE: u32 = 38; // a giocatore, b arma: ritirata o restituita potenziata
    pub const OVERHEAT: u32 = 39; // a giocatore, b arma
    pub const RESPAWN: u32 = 40; // a giocatore: rinascita in Deathmatch
    pub const WEAPON_DROP: u32 = 41; // a vittima, b arma | (potenziata << 7)
    pub const WEAPON_TAKE: u32 = 42; // a raccoglitore, b arma | (potenziata << 7) | (solo_munizioni << 8)
    pub const LADDER: u32 = 43; // Gioco delle armi: a giocatore, b posto raggiunto | (sceso << 8)
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Cfg {
    // giocatore
    pub walk: f32,
    pub sprint: f32,
    pub sprint_secs: f32,
    pub rest_secs: f32,
    pub accel: f32,
    pub radius: f32,
    pub aim_secs: f32,
    pub aim_speed: f32,
    pub run_out: f32,
    pub hp: f32,
    pub heal_wait: f32,
    pub heal_rate: f32,
    pub melee_dmg: f32,
    pub melee_secs: f32,
    pub melee_range: f32,
    pub jump_h: f32,
    pub jump_cost: f32,
    pub air_control: f32,
    pub crouch_speed: f32,
    pub crouch_secs: f32,
    pub crouch_spread: f32,
    pub slide_speed: f32,
    pub slide_secs: f32,
    pub slide_cost: f32,
    // ondate
    pub base: f32,
    pub per_wave: f32,
    pub per_player: f32,
    pub hp0: f32,
    pub hp_step: f32,
    pub hp_linear: f32,
    pub hp_growth: f32,
    pub pause: f32,
    pub first_pause: f32,
    pub gap: f32,
    pub gap_decay: f32,
    pub gap_min: f32,
    pub last_wait: f32,
    // nemici
    pub slow: f32,
    pub run: f32,
    /// Quota di Brinati veloci alla prima ondata, e ondata da cui sono tutti veloci.
    pub fast_share: f32,
    pub fast_wave: f32,
    pub zampognaro_speed: f32,
    /// Ritmo di gesti e passi: 1 pieno, sotto più lenti. Vale insieme per i tempi di gioco e per l'animazione, così il colpo arriva quando lo si vede.
    pub tempo: f32,
    pub hit: f32,
    pub windup: f32,
    pub recover: f32,
    pub reach: f32,
    pub tear_secs: f32,
    pub climb_secs: f32,
    pub folata_wave: f32,
    pub zampognaro_wave: f32,
    // economia
    pub start_kwh: f32,
    pub k_hit: f32,
    pub k_kill: f32,
    pub k_head: f32,
    pub k_panel: f32,
    pub k_panel_max: f32,
    pub fix_secs: f32,
    // cooperativa
    pub down_secs: f32,
    pub aid_secs: f32,
    pub aid_hp: f32,
    pub safe_secs: f32,
    pub solo_lives: f32,
    pub solo_secs: f32,
    pub k_aid: f32,
    // sede
    pub instalment: f32,
    pub per_head: f32,
    pub k_gift: f32,
    pub gift_open: f32,
    pub gift_wait: f32,
    pub lit_max: f32,
    pub lit_storm: f32,
    pub switch_wait: f32,
    pub storm_every: f32,
    pub storm_late: f32,
    pub lit_pull: f32,
    pub far: f32,
    pub k_trap: f32,
    pub trap_wait: f32,
    pub trap_secs: [f32; 3],
    /// Quanta velocità resta a chi è rallentato da un'arma.
    pub slowed: f32,
    pub k_badge: [f32; 3],
    pub aid_fast: f32,
    pub reload_fast: f32,
    pub k_snoc: f32,
    pub snoc_secs: f32,
    pub snoc_wait: f32,
    // granate
    pub grenade_start: f32,
    pub grenade_max: f32,
    pub grenade_wave: f32,
    pub grenade_cost: f32,
    pub grenade_fuse: f32,
    pub grenade_speed: f32,
    pub grenade_radius: f32,
    pub grenade_dmg: f32,
    pub grenade_self_radius: f32,
    pub grenade_self_dmg: f32,
    pub grenade_throw: f32,
    // deathmatch
    pub dm_duration: f32,
    pub dm_respawn: f32,
    pub dm_k_hit: f32,
    pub dm_k_kill: f32,
    pub dm_k_head: f32,
    pub dm_melee_dmg: f32,
    pub dm_grenade_dmg: f32,
    pub dm_grenade_radius: f32,
    pub dm_trap_dps: f32,
    pub dm_trap_slow: f32,
    /// Quanto si paga alle rastrelliere, armi e munizioni, rispetto a Brinati.
    pub dm_rack_price: f32,
    /// Durata massima del Gioco delle armi.
    pub dm_ladder_secs: f32,
    /// PvP: danno di un razzo che prende in pieno. L'esplosione da sola cala con la distanza.
    pub dm_rocket_direct: f32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Weapon {
    pub damage: f32,
    pub head: f32,
    pub pellets: f32,
    pub spread: f32,
    pub spread_aim: f32,
    pub bloom: f32,
    pub gap: f32,
    pub mag: f32,
    pub reserve: f32,
    pub reload: f32,
    pub auto: f32,
    pub range: f32,
    pub knock: f32,
    pub cost: f32,
    pub ammo_cost: f32,
    pub kick: f32,
    /// Colpi per ogni pressione, e tempo tra l'uno e l'altro.
    pub burst: f32,
    pub burst_gap: f32,
    /// Nemici attraversati da un colpo.
    pub pierce: f32,
    /// Secondi per cui chi è colpito resta inchiodato.
    pub pin: f32,
    /// Mezza apertura del cono in radianti: se c'è, colpisce tutti quelli dentro.
    pub cone: f32,
    /// Secondi di rallentamento.
    pub slow: f32,
    /// Colpi recuperati al secondo in una zona accesa.
    pub solar: f32,
    /// Peso nel pacco di Natale.
    pub gift: f32,
    /// Raggio di esplosione ad area (0 = nessuna).
    pub splash: f32,
    /// Velocità del razzo dritto senza gravità (0 = hitscan).
    pub rocket: f32,
    /// Numero di salti di arco elettrico verso nemici vicini (0 = nessuno).
    pub chain: f32,
    /// Raggio in metri di ciascun salto di arco elettrico (0 = predefinito 4,5 m).
    pub chain_range: f32,
    /// Secondi di uso continuo prima del surriscaldamento (0 = non si surriscalda).
    pub overheat: f32,
    /// Secondi di blocco dopo il surriscaldamento.
    pub cool_lock: f32,
    /// Moltiplicatore di velocità mentre l'arma è attiva (0 = nessun rallentamento).
    pub heavy: f32,
    /// Danno base e moltiplicatore testa ribilanciati per il Deathmatch (PvP).
    pub pvp_damage: f32,
    pub pvp_head: f32,
}

pub const MOVE: u32 = 1;
pub const BULLET: u32 = 2;
pub const PLAYER_ONLY: u32 = 4;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct MBox {
    pub x1: f32,
    pub z1: f32,
    pub x2: f32,
    pub z2: f32,
    pub y1: f32,
    pub y2: f32,
    /// Quelli in vigore adesso: zero se il varco è aperto.
    pub flags: u32,
    pub full: u32,
    /// Varco (più uno) o posto del pacco (più `site::GIFT_TAG`) a cui appartiene.
    pub tag: u32,
}

/// Una stanza: serve a sapere in che zona ci si trova.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Room {
    pub x1: f32,
    pub z1: f32,
    pub x2: f32,
    pub z2: f32,
    pub floor: u32,
    pub zone: u32,
}

/// Passaggio che si apre: con i kWh, a un'ondata fissa, o quando le due zone sono aperte.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Gate {
    pub x1: f32,
    pub z1: f32,
    pub x2: f32,
    pub z2: f32,
    pub floor: u32,
    pub za: u32,
    pub zb: u32,
    pub wave: u32,
    /// Zona che si compra da qui, più uno.
    pub buy: u32,
    pub shutter: u32,
}

/// Quadri, timbratrici, trappole, granate, inverter; `n` verso la stanza.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Point {
    pub x: f32,
    pub z: f32,
    pub nx: f32,
    pub nz: f32,
    pub floor: u32,
    pub kind: u32,
    pub arg: u32,
    pub room: u32,
}

/// Posto possibile del pacco; `n` verso la stanza.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct GiftSpot {
    pub x: f32,
    pub z: f32,
    pub nx: f32,
    pub nz: f32,
    pub floor: u32,
    pub zone: u32,
}

/// Due rampe affiancate con pianerottolo. Oltre `mid` si sta sulla rampa bassa.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Stairs {
    pub x1: f32,
    pub z1: f32,
    pub x2: f32,
    pub z2: f32,
    pub mid: f32,
    pub top: f32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Opening {
    pub x: f32,
    pub z: f32,
    /// Verso l'interno.
    pub nx: f32,
    pub nz: f32,
    pub half: f32,
    pub active: u32,
    pub zone: u32,
    /// Lucernario: si entra dall'alto e non si ripara.
    pub sky: u32,
    /// Portone principale in zona partenza: attira più nemici e regge fino a 3 strappatori affiancati.
    pub portone: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Rack {
    pub x: f32,
    pub z: f32,
    pub nx: f32,
    pub nz: f32,
    pub floor: u32,
    pub weapon: u32,
    pub dm_only: u32,
}

#[repr(C)]
pub struct Map {
    pub n_boxes: u32,
    /// I primi `n_move` volumi fermano chi cammina.
    pub n_move: u32,
    pub n_open: u32,
    pub n_racks: u32,
    pub n_rooms: u32,
    pub n_gates: u32,
    pub n_points: u32,
    pub n_gifts: u32,
    pub boxes: [MBox; MAX_BOXES],
    pub open: [Opening; MAX_OPENINGS],
    pub racks: [Rack; MAX_RACKS],
    pub rooms: [Room; MAX_ROOMS],
    pub gates: [Gate; MAX_GATES],
    pub points: [Point; MAX_POINTS],
    pub gifts: [GiftSpot; MAX_GIFTS],
    pub zone_cost: [f32; MAX_ZONES],
    pub stairs: Stairs,
    /// Vuoto sull'atrio: chi ci entra dal piano di sopra cade di sotto.
    pub hole: [f32; 4],
    /// Salto dal ballatoio: da dove e dove si arriva.
    pub jump: [f32; 4],
    pub spawn: [[f32; 2]; MAX_PLAYERS],
    /// Tetto a capanna. Senza navate c'è un soffitto piano sopra il primo piano.
    pub roof: [Nave; MAX_NAVES],
}

/// Una navata lungo x tra due valori di z: dalle gronde, alte `eave`, le falde salgono di `slope` per metro fino al colmo.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Nave {
    pub z1: f32,
    pub z2: f32,
    pub eave: f32,
    pub slope: f32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Cmd {
    pub buttons: u32,
    /// 65536-esimi di giro.
    pub yaw: u32,
    /// Da -16384 (giù) a 16384 (su).
    pub pitch: i32,
    /// Istante mostrato a chi comanda, in sedicesimi di tick: serve a colpire ciò che si vede.
    pub view: u32,
}

/// Stato completo di un giocatore: viaggia così com'è nello snapshot di chi lo controlla.
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Player {
    pub x: f32,
    pub z: f32,
    pub vx: f32,
    pub vz: f32,
    pub stamina: f32,
    pub aim: f32,
    pub hp: f32,
    pub heal: f32,
    pub cooldown: f32,
    pub reload: f32,
    pub swap: f32,
    pub melee: f32,
    pub bloom: f32,
    pub fix: f32,
    pub run_out: f32,
    pub queued: f32,
    pub alive: u32,
    pub running: u32,
    pub slot: u32,
    pub weapon: [u32; 2],
    pub mag: [u32; 2],
    pub reserve: [u32; 2],
    pub kwh: u32,
    pub prev: u32,
    pub shots: u32,
    pub fixed: u32,
    pub yaw: u32,
    pub pitch: i32,
    /// Secondi rimasti a terra.
    pub down: f32,
    /// Avanzamento del rialzo che sto ricevendo, da 0 a 1; `help_t` lo tiene vivo.
    pub help: f32,
    pub help_t: f32,
    /// Secondi di protezione dopo un rialzo o un rientro.
    pub safe: f32,
    /// Chi sto rialzando, più uno. Il tempo trascorso è in `fix`.
    pub helping: u32,
    /// Rialzi automatici rimasti, per chi gioca da solo.
    pub lives: u32,
    pub auto: u32,
    /// Quota dei piedi, velocità di caduta e piano.
    pub y: f32,
    pub vy: f32,
    pub floor: u32,
    /// Colpi della raffica ancora da sparare.
    pub burst: u32,
    /// Frazione di colpo già ricaricata dal sole.
    pub charge: f32,
    /// In ordine di acquisto: quando si cade si perde l'ultimo.
    pub badges: [u32; 3],
    /// 1 dal distacco all'atterraggio.
    pub air: u32,
    /// Granate in tasca, miccia in cottura (s), recupero dopo il lancio (s).
    pub grenades: u32,
    pub cook: f32,
    pub throw_t: f32,
    /// Tick da cui vale l'ultima caduta o l'ultimo rialzo: vedi `player::on_foot`.
    pub life_at: u32,
    /// 1 se l'arma nello slot è stata potenziata dalla SNOCUTRICE.
    pub upgraded: [u32; 2],
    /// Calore accumulato (0..1) e secondi di blocco per surriscaldamento.
    pub heat: f32,
    pub overheated: f32,
    /// Secondi di rallentamento (trappole o armi rallentanti in Deathmatch).
    pub slow: f32,
    /// Secondi rimasti al respawn in Deathmatch.
    pub respawn: f32,
    /// Punti uccisione in Deathmatch (persistono alla morte). Nel Gioco delle armi, le armi già superate.
    pub score: u32,
    /// Squadra in Deathmatch a squadre: 0 = Rossa, 1 = Blu.
    pub team: u32,
    /// Fattore accovacciamento fluido (0 = in piedi, 1 = accovacciato).
    pub crouch: f32,
    /// Secondi rimanenti di scivolata (0 = fermo/non in scivolata).
    pub slide_t: f32,
    /// Attesa prima di poter scivolare di nuovo.
    pub slide_cd: f32,
    /// Direzione orizzontale bloccata all'inizio della scivolata.
    pub slide_x: f32,
    pub slide_z: f32,
}

/// Stato della sede, uguale per tutti: viaggia in ogni snapshot.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Site {
    /// Zone aperte, zone accese, varchi aperti: un bit ciascuno.
    pub zones: u32,
    pub lit: u32,
    pub gates: u32,
    /// Già versati per la scala, e quanto manca.
    pub paid: u32,
    pub due: u32,
    /// Quadro generale attivato.
    pub grid: u32,
    /// 0 no, 1 in arrivo, 2 in corso.
    pub storm: u32,
    pub storm_t: f32,
    /// Posto del pacco; 0 chiuso, 1 si apre, 2 aperto: l'arma è solo di chi ha pagato (`gift_by`).
    pub gift: u32,
    pub gift_state: u32,
    pub gift_t: f32,
    pub gift_by: u32,
    pub gift_w: u32,
    /// Secondi rimasti e attesa prima di poterle riusare.
    pub trap_t: [f32; 3],
    pub trap_wait: [f32; 3],
    pub switch_t: [f32; MAX_ZONES],
    /// Ordine di accensione: si spegne la più vecchia.
    pub lit_at: [u32; MAX_ZONES],
    /// Inverter FV nell'Ala ovest (T1 Prodotto) attivo: sblocca il Quadro generale e l'Ala est.
    pub inverter: u32,
    /// Secondi rimasti di Morte istantanea (0 = inattiva).
    pub insta_t: f32,
    /// 1 se Punti doppi (×2 kWh) attivo per l'ondata corrente.
    pub double_pts: u32,
    /// Quanti drop sono già comparsi in questa ondata (max 1).
    pub drops_wave: u32,
    /// Drop a terra: [x, y, z, secondi rimasti, tipo (1..3)].
    pub drops: [[f32; 5]; MAX_DROPS],
    /// SNOCUTRICE: 0 libera, 1 elabora, 2 pronta da ritirare.
    pub snoc_state: u32,
    pub snoc_t: f32,
    pub snoc_by: u32,
    pub snoc_w: u32,
    pub snoc_slot: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Stats {
    pub kills: u32,
    pub heads: u32,
    pub shots: u32,
    pub hits: u32,
    pub panels: u32,
    pub k_hits: u32,
    pub k_kills: u32,
    pub k_heads: u32,
    pub k_panels: u32,
    pub hurts: u32,
    pub aids: u32,
    pub downs: u32,
    pub spent: u32,
    /// Tick dell'ultima uccisione (usato in Deathmatch per lo spareggio in caso di parità).
    pub last_kill: u32,
}

#[repr(C)]
pub struct Enemies {
    pub x: [f32; MAX_ENEMIES],
    pub z: [f32; MAX_ENEMIES],
    pub yaw: [f32; MAX_ENEMIES],
    pub hp: [f32; MAX_ENEMIES],
    pub max: [f32; MAX_ENEMIES],
    pub state: [u32; MAX_ENEMIES],
    /// Cambia a ogni riuso del posto: distingue due nemici diversi con lo stesso indice.
    pub generation: [u32; MAX_ENEMIES],
    pub vx: [f32; MAX_ENEMIES],
    pub vz: [f32; MAX_ENEMIES],
    pub speed: [f32; MAX_ENEMIES],
    pub timer: [f32; MAX_ENEMIES],
    pub stagger: [f32; MAX_ENEMIES],
    pub open: [u32; MAX_ENEMIES],
    pub target: [u32; MAX_ENEMIES],
    pub direct: [u32; MAX_ENEMIES],
    pub back: [u32; MAX_ENEMIES],
    pub check_x: [f32; MAX_ENEMIES],
    pub check_z: [f32; MAX_ENEMIES],
    pub check_t: [f32; MAX_ENEMIES],
    pub y: [f32; MAX_ENEMIES],
    pub vy: [f32; MAX_ENEMIES],
    pub floor: [u32; MAX_ENEMIES],
    pub slow: [f32; MAX_ENEMIES],
    /// Categoria: 0 Brinato, 1 Folata, 2 Zampognaro.
    pub kind: [u32; MAX_ENEMIES],
    /// Secondi rimasti di potenziamento dallo Zampognaro.
    pub buff: [f32; MAX_ENEMIES],
    /// Attesa per abilità (balzo Folata o suono Zampognaro).
    pub skill_t: [f32; MAX_ENEMIES],
    /// Segno/timer della schivata laterale della Folata.
    pub strafe: [f32; MAX_ENEMIES],
    /// Evita doppio colpo durante lo stesso balzo della Folata.
    pub lunge_hit: [u32; MAX_ENEMIES],
}

/// Nemici come li vede chi agisce: riavvolti sul server, interpolati sul client.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct View {
    pub x: [f32; MAX_ENEMIES],
    pub y: [f32; MAX_ENEMIES],
    pub z: [f32; MAX_ENEMIES],
    pub yaw: [f32; MAX_ENEMIES],
    pub hp: [f32; MAX_ENEMIES],
    pub state: [u32; MAX_ENEMIES],
    pub generation: [u32; MAX_ENEMIES],
    pub kind: [u32; MAX_ENEMIES],
    pub buff: [u32; MAX_ENEMIES],
}

/// Giocatori come li vede chi agisce in Deathmatch: riavvolti sul server, interpolati sul client.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct PlayerView {
    pub x: [f32; MAX_PLAYERS],
    pub y: [f32; MAX_PLAYERS],
    pub z: [f32; MAX_PLAYERS],
    pub yaw: [f32; MAX_PLAYERS],
    pub alive: [u32; MAX_PLAYERS],
    pub generation: [u32; MAX_PLAYERS],
    pub crouch: [f32; MAX_PLAYERS],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Shot {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    /// 0 nulla, 1 muro, 2 corpo, 3 testa.
    pub kind: u32,
    pub enemy: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Event {
    pub kind: u32,
    pub a: u32,
    pub b: u32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Match {
    pub tick: u32,
    pub phase: u32,
    pub wave: u32,
    pub timer: f32,
    pub to_spawn: u32,
    pub alive: u32,
    pub spawn_t: f32,
    pub last_t: f32,
    pub rng: u32,
    pub field_next: u32,
    /// 1 sul server: solo lì si fanno danni e si assegnano kWh.
    pub authority: u32,
    /// Per le prove: i giocatori non subiscono danni.
    pub god: u32,
    pub rescued: u32,
    /// 0 = Brinati (cooperativa), 1 = Deathmatch (tutti contro tutti), 2 = Deathmatch a squadre, 3 = Gioco delle armi.
    pub mode: u32,
    /// Punteggio delle due squadre in Deathmatch a squadre (0 = Rossa, 1 = Blu).
    pub team_score: [u32; 2],
    /// Tick dell'ultima uccisione di ciascuna squadra (spareggio).
    pub team_last_kill: [u32; 2],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Grenade {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub fuse: f32,
    pub owner: u32,
    pub id: u32,
    pub bounce_cd: f32,
    /// 0 = granata/pallina, 1 = razzo dritto senza gravità.
    pub kind: u32,
    pub dmg: f32,
    pub radius: f32,
}

/// Arma caduta a terra alla morte di un giocatore in Deathmatch / Deathmatch a squadre.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct WeaponDrop {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub ttl: f32,
    pub floor: u32,
    pub weapon: u32,
    pub upgraded: u32,
    pub mag: u32,
    pub reserve: u32,
}

#[repr(C)]
pub struct World {
    pub cfg: Cfg,
    pub weapons: [Weapon; MAX_WEAPONS],
    pub weapons_up: [Weapon; MAX_WEAPONS],
    pub map: Map,
    pub cmd: [Cmd; MAX_PLAYERS],
    pub players: [Player; MAX_PLAYERS],
    pub joined: [u32; MAX_PLAYERS],
    pub stats: [Stats; MAX_PLAYERS],
    pub en: Enemies,
    pub view: View,
    pub hist: [View; HISTORY],
    pub panels: [u32; MAX_OPENINGS],
    pub site: Site,
    pub m: Match,
    pub shots: [Shot; MAX_SHOTS],
    pub shot_n: u32,
    pub events: [Event; MAX_EVENTS],
    pub event_n: u32,
    pub grenades: [Grenade; MAX_GRENADES],
    pub grenade_seq: u32,
    pub pview: PlayerView,
    pub phist: [PlayerView; HISTORY],
    pub pgen: [u32; MAX_PLAYERS],
    /// Chi ha attivato ciascuna trappola (immune alla propria trappola, riceve i punti) e timer dei danni periodici.
    pub trap_by: [u32; 3],
    pub trap_cd: [f32; 3],
    pub wdrops: [WeaponDrop; MAX_WEAPON_DROPS],
    /// Armi del Gioco delle armi, nell'ordine: finisce al primo zero.
    pub ladder: [u32; MAX_WEAPONS],
    pub anim: anim::Anim,
    pub nav: nav::Nav,
}

impl World {
    pub fn weapon_cfg(&self, id: u32, upgraded: u32) -> Weapon {
        if upgraded != 0 { self.weapons_up[id as usize] } else { self.weapons[id as usize] }
    }

    pub fn event(&mut self, kind: u32, a: u32, b: u32, x: f32, y: f32, z: f32) {
        let n = self.event_n as usize;
        if self.m.authority != 0 && n < MAX_EVENTS {
            self.events[n] = Event { kind, a, b, x, y, z };
            self.event_n += 1;
        }
    }

    /// Numero pseudo-casuale tra 0 e 1. Solo per il server: il client non lo usa mai.
    pub fn rand(&mut self) -> f32 {
        let r = &mut self.m.rng;
        *r ^= *r << 13;
        *r ^= *r >> 17;
        *r ^= *r << 5;
        (*r >> 8) as f32 / 16_777_216.0
    }
}

// ---- Interfaccia WASM ----

struct Shared(UnsafeCell<World>);
// SAFETY: il modulo WASM è a thread singolo e ogni funzione esportata termina prima della successiva.
unsafe impl Sync for Shared {}
// SAFETY: `World` contiene solo interi e numeri in virgola mobile, per cui tutti zeri è un valore valido.
static WORLD: Shared = Shared(UnsafeCell::new(unsafe { std::mem::zeroed() }));

fn world() -> &'static mut World {
    // SAFETY: vedi sopra; nessuna funzione esportata ne chiama un'altra.
    unsafe { &mut *WORLD.0.get() }
}

#[unsafe(no_mangle)]
pub extern "C" fn world_ptr() -> *mut World {
    WORLD.0.get()
}

/// Scostamento in byte di un campo. L'ordine è quello di `FIELDS` in sim.ts.
#[unsafe(no_mangle)]
pub extern "C" fn offset(field: u32) -> usize {
    const O: [usize; 81] = [
        offset_of!(World, cfg),
        offset_of!(World, weapons),
        offset_of!(World, map.n_boxes),
        offset_of!(World, map.boxes),
        offset_of!(World, map.open),
        offset_of!(World, map.racks),
        offset_of!(World, map.spawn),
        offset_of!(World, cmd),
        offset_of!(World, players),
        offset_of!(World, joined),
        offset_of!(World, stats),
        offset_of!(World, en.x),
        offset_of!(World, en.z),
        offset_of!(World, en.yaw),
        offset_of!(World, en.hp),
        offset_of!(World, en.max),
        offset_of!(World, en.state),
        offset_of!(World, en.generation),
        offset_of!(World, view.x),
        offset_of!(World, view.z),
        offset_of!(World, view.yaw),
        offset_of!(World, view.hp),
        offset_of!(World, view.state),
        offset_of!(World, view.generation),
        offset_of!(World, panels),
        offset_of!(World, m),
        offset_of!(World, shots),
        offset_of!(World, shot_n),
        offset_of!(World, events),
        offset_of!(World, event_n),
        offset_of!(World, anim.mats),
        offset_of!(World, anim.colors),
        offset_of!(World, anim.parts),
        offset_of!(World, anim.light_mats),
        offset_of!(World, anim.light_colors),
        offset_of!(World, anim.lights),
        offset_of!(World, anim.sil),
        offset_of!(World, anim.sil_n),
        offset_of!(World, anim.px),
        offset_of!(World, anim.pz),
        offset_of!(World, anim.pyaw),
        offset_of!(World, anim.ppitch),
        offset_of!(World, anim.pshow),
        offset_of!(World, anim.pcolor),
        offset_of!(World, nav.blocked),
        offset_of!(World, nav.field),
        offset_of!(World, map.rooms),
        offset_of!(World, map.gates),
        offset_of!(World, map.points),
        offset_of!(World, map.gifts),
        offset_of!(World, map.zone_cost),
        offset_of!(World, map.stairs),
        offset_of!(World, map.hole),
        offset_of!(World, map.jump),
        offset_of!(World, site),
        offset_of!(World, en.y),
        offset_of!(World, view.y),
        offset_of!(World, anim.py),
        offset_of!(World, anim.sil_y),
        offset_of!(World, en.slow),
        offset_of!(World, en.kind),
        offset_of!(World, en.buff),
        offset_of!(World, view.kind),
        offset_of!(World, view.buff),
        offset_of!(World, anim.bone_mats),
        offset_of!(World, grenades),
        offset_of!(World, anim.pbone_mats),
        offset_of!(World, anim.pweapon),
        offset_of!(World, anim.pflags),
        offset_of!(World, weapons_up),
        offset_of!(World, pview.x),
        offset_of!(World, pview.y),
        offset_of!(World, pview.z),
        offset_of!(World, pview.yaw),
        offset_of!(World, pview.alive),
        offset_of!(World, pview.crouch),
        offset_of!(World, anim.pthrow),
        offset_of!(World, wdrops),
        offset_of!(World, ladder),
        offset_of!(World, map.roof),
        size_of::<World>(),
    ];
    O.get(field as usize).copied().unwrap_or(usize::MAX)
}

/// Da chiamare una volta, dopo aver scritto configurazione e mappa.
#[unsafe(no_mangle)]
pub extern "C" fn map_ready() {
    let w = world();
    w.nav.build(&w.map);
    w.site.gift = u32::MAX;
    site::reset(w);
    w.panels = [PANELS; MAX_OPENINGS];
}
/// Per la visita: tutto aperto e acceso.
#[unsafe(no_mangle)]
pub extern "C" fn open_everything() {
    site::open_everything(world());
}
#[unsafe(no_mangle)]
pub extern "C" fn open_zones(zones: u32, lit: u32) {
    site::open_zones(world(), zones, lit);
}
/// Sul client, dopo aver copiato lo stato della sede: apre e chiude i volumi di conseguenza.
#[unsafe(no_mangle)]
pub extern "C" fn sync_site(gates: u32, gift: u32) {
    site::sync(world(), gates, gift);
}
/// Cosa userebbe il giocatore premendo «usa»: tipo nei 16 bit alti, indice in quelli bassi.
#[unsafe(no_mangle)]
pub extern "C" fn use_target(i: usize) -> u32 {
    let w = world();
    let (kind, k) = site::target(w, &w.players[i.min(MAX_PLAYERS - 1)]);
    kind << 16 | k as u32
}
/// Quota del suolo in un punto di un piano.
#[unsafe(no_mangle)]
pub extern "C" fn ground(x: f32, z: f32, floor: u32) -> f32 {
    site::ground(&world().map, x, z, floor)
}
#[unsafe(no_mangle)]
pub extern "C" fn join(i: usize) {
    if i < MAX_PLAYERS {
        enemy::join(world(), i);
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn leave(i: usize) {
    if i < MAX_PLAYERS {
        enemy::leave(world(), i);
    }
}
/// Ha perso la rete: il posto resta suo, ma in partita non c'è.
#[unsafe(no_mangle)]
pub extern "C" fn away(i: usize) {
    if i < MAX_PLAYERS {
        enemy::away(world(), i);
    }
}
/// È tornato: JavaScript ha già riscritto il suo stato.
#[unsafe(no_mangle)]
pub extern "C" fn back(i: usize) {
    if i < MAX_PLAYERS {
        enemy::back(world(), i);
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn start_match(seed: u32) {
    enemy::start_match(world(), seed);
}
#[unsafe(no_mangle)]
pub extern "C" fn set_mode(m: u32) {
    let w = world();
    w.m.mode = m;
    if mode::is_dm(m) {
        site::reset(w);
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn set_team(i: usize, team: u32) {
    if i < MAX_PLAYERS {
        world().players[i].team = team & 1;
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn step_player(i: usize) {
    if i < MAX_PLAYERS {
        player::step(world(), i);
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn tick() {
    enemy::tick(world());
}
/// Solo per le prove: salta a un'ondata.
#[unsafe(no_mangle)]
pub extern "C" fn jump_to_wave(n: u32) {
    enemy::begin_wave(world(), n.max(1));
}
#[unsafe(no_mangle)]
pub extern "C" fn animate(dt: f32, cam_x: f32, cam_y: f32, cam_z: f32) {
    anim::animate(world(), dt, cam_x, cam_y, cam_z);
}
/// Il punto è raggiungibile a piedi dalla partenza?
#[unsafe(no_mangle)]
pub extern "C" fn walkable(x: f32, z: f32, floor: u32) -> u32 {
    let w = world();
    let s = w.map.spawn[0];
    w.nav.reachable(s, [x, z], floor) as u32
}
/// Dagli occhi in A si vede il busto in B? Serve ai giocatori automatici delle prove.
#[unsafe(no_mangle)]
pub extern "C" fn sight(ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32) -> u32 {
    let (dx, dy, dz) = (bx - ax, by - ay + 1.2 - EYE, bz - az);
    let l = (dx * dx + dy * dy + dz * dz).sqrt().max(0.01);
    (ray::map(&world().map, [ax, ay + EYE, az], [dx / l, dy / l, dz / l], l) >= l) as u32
}
/// In `could_see`: quanto si guarda di lato, in metri, e quanto avanti, in secondi di corsa. Copre il ritardo della rete.
const LEAN: f32 = 1.8;
const LEAD: f32 = 0.25;
/// Due avversari potrebbero vedersi, adesso o spostandosi di un passo? Il server manda le posizioni solo se è così.
#[unsafe(no_mangle)]
pub extern "C" fn could_see(a: usize, b: usize) -> u32 {
    let w = world();
    let (p, q) = (&w.players[a.min(MAX_PLAYERS - 1)], &w.players[b.min(MAX_PLAYERS - 1)]);
    let clear = |ax: f32, az: f32, bx: f32, by: f32, bz: f32| {
        let (dx, dy, dz) = (bx - ax, by - p.y - EYE, bz - az);
        let l = (dx * dx + dy * dy + dz * dz).sqrt().max(0.01);
        !ray::blocked(&w.map, [ax, p.y + EYE, az], [dx / l, dy / l, dz / l], l)
    };
    if clear(p.x, p.z, q.x, q.y + 1.2, q.z) || clear(p.x + p.vx * LEAD, p.z + p.vz * LEAD, q.x + q.vx * LEAD, q.y + 1.6, q.z + q.vz * LEAD) {
        return 1;
    }
    // Di lato, alla testa: un passo di uno, dell'altro o di tutti e due.
    let (dx, dz) = (q.x - p.x, q.z - p.z);
    let l = (dx * dx + dz * dz).sqrt().max(0.01);
    let (sx, sz) = (-dz / l * LEAN, dx / l * LEAN);
    [-1.0, 0.0, 1.0].iter().any(|i| {
        [-1.0, 0.0, 1.0].iter().any(|j| clear(p.x + sx * i, p.z + sz * i, q.x + sx * j, q.y + 1.6, q.z + sz * j))
    }) as u32
}
#[unsafe(no_mangle)]
pub extern "C" fn state_hash() -> u32 {
    let mut h = 0x811c_9dc5u32;
    let mut mix = |v: u32| h = (h ^ v).wrapping_mul(0x0100_0193);
    let w = world();
    for p in &w.players {
        [p.x, p.z, p.vx, p.vz, p.stamina, p.hp, p.bloom].iter().for_each(|v| mix(v.to_bits()));
        [p.kwh, p.shots, p.mag[0], p.reserve[0], p.alive, p.lives, p.floor, p.y.to_bits(), p.grenades, p.cook.to_bits(), p.upgraded[0], p.upgraded[1], p.heat.to_bits(), p.overheated.to_bits(), p.crouch.to_bits(), p.slide_t.to_bits()].iter().for_each(|v| mix(*v));
    }
    for g in &w.grenades {
        if g.fuse > 0.0 {
            [g.x, g.y, g.z, g.fuse].iter().for_each(|v| mix(v.to_bits()));
        }
    }
    for e in 0..MAX_ENEMIES {
        mix(w.en.x[e].to_bits());
        mix(w.en.z[e].to_bits());
        mix(w.en.hp[e].to_bits());
        mix(w.en.state[e]);
        mix(w.en.kind[e]);
    }
    mix(w.m.wave);
    [w.site.zones, w.site.lit, w.site.gates, w.site.gift, w.site.insta_t.to_bits(), w.site.double_pts, w.site.snoc_state, w.site.snoc_w].iter().for_each(|v| mix(*v));
    for d in &w.site.drops {
        if d[3] > 0.0 {
            d.iter().for_each(|v| mix(v.to_bits()));
        }
    }
    for d in &w.wdrops {
        if d.ttl > 0.0 {
            [d.x.to_bits(), d.y.to_bits(), d.z.to_bits(), d.ttl.to_bits(), d.floor, d.weapon, d.upgraded, d.mag, d.reserve]
                .iter()
                .for_each(|v| mix(*v));
        }
    }
    h
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Stanza 10x10 con una finestra a nord e una scrivania.
    pub fn test_world() -> Box<World> {
        // SAFETY: tutti zeri è un valore valido per `World`.
        let mut w: Box<World> = unsafe { Box::<World>::new_zeroed().assume_init() };
        w.cfg = Cfg {
            walk: 4.2, sprint: 6.4, sprint_secs: 4.0, rest_secs: 6.0, accel: 14.0, radius: 0.35, aim_secs: 0.2, aim_speed: 0.6,
            run_out: 0.2, hp: 100.0, heal_wait: 5.0, heal_rate: 40.0, melee_dmg: 60.0, melee_secs: 0.7, melee_range: 1.7, jump_h: 0.55, jump_cost: 0.12, air_control: 0.25,
            crouch_speed: 0.55, crouch_secs: 0.16, crouch_spread: 0.68, slide_speed: 7.8, slide_secs: 0.55, slide_cost: 0.18,
            base: 6.0, per_wave: 2.8, per_player: 0.75, hp0: 90.0, hp_step: 35.0, hp_linear: 10.0, hp_growth: 1.15, pause: 12.0,
            first_pause: 1.0, gap: 2.0, gap_decay: 0.90, gap_min: 0.25, last_wait: 60.0,
            slow: 1.3, run: 5.6, fast_share: 0.1, fast_wave: 6.0, zampognaro_speed: 2.16, tempo: 0.8, hit: 40.0, windup: 0.4, recover: 0.7, reach: 1.5, tear_secs: 2.4, climb_secs: 1.0,
            folata_wave: 5.0, zampognaro_wave: 8.0,
            start_kwh: 400.0, k_hit: 8.0, k_kill: 50.0, k_head: 90.0, k_panel: 8.0, k_panel_max: 80.0, fix_secs: 0.7,
            down_secs: 30.0, aid_secs: 3.5, aid_hp: 50.0, safe_secs: 1.5, solo_lives: 2.0, solo_secs: 5.0, k_aid: 60.0,
            instalment: 250.0, per_head: 500.0, k_gift: 900.0, gift_open: 1.5, gift_wait: 10.0, lit_max: 3.0, lit_storm: 2.0, switch_wait: 20.0,
            storm_every: 4.0, storm_late: 8.0, lit_pull: 2.0, far: 30.0, k_trap: 800.0, trap_wait: 45.0, trap_secs: [15.0, 6.0, 20.0],
            slowed: 0.5, k_badge: [1500.0, 2000.0, 2500.0],
            aid_fast: 0.5, reload_fast: 0.6, k_snoc: 5000.0, snoc_secs: 3.5, snoc_wait: 12.0,
            grenade_start: 2.0, grenade_max: 4.0, grenade_wave: 2.0, grenade_cost: 250.0, grenade_fuse: 3.5, grenade_speed: 13.5,
            grenade_radius: 5.0, grenade_dmg: 420.0, grenade_self_radius: 3.8, grenade_self_dmg: 65.0, grenade_throw: 0.45,
            dm_duration: 300.0, dm_respawn: 3.0, dm_k_hit: 20.0, dm_k_kill: 300.0, dm_k_head: 400.0,
            dm_melee_dmg: 50.0, dm_grenade_dmg: 110.0, dm_grenade_radius: 4.5, dm_trap_dps: 32.0, dm_trap_slow: 0.55, dm_rack_price: 0.5, dm_ladder_secs: 600.0, dm_rocket_direct: 150.0,
        };
        w.weapons[1] = Weapon {
            damage: 30.0, head: 3.0, pellets: 1.0, spread: 0.0, spread_aim: 0.0, bloom: 0.0, gap: 0.15, mag: 10.0, reserve: 90.0,
            reload: 1.3, auto: 0.0, range: 60.0, knock: 0.0, cost: 0.0, ammo_cost: 150.0, kick: 0.0,
            burst: 1.0, burst_gap: 0.0, pierce: 1.0, pin: 0.0, cone: 0.0, slow: 0.0, solar: 0.0, gift: 1.0,
            splash: 0.0, rocket: 0.0, chain: 0.0, chain_range: 0.0, overheat: 0.0, cool_lock: 0.0, heavy: 0.0, pvp_damage: 20.0, pvp_head: 2.0,
        };
        w.weapons[2] = Weapon { cost: 500.0, mag: 2.0, reserve: 40.0, pellets: 9.0, pvp_damage: 11.0, pvp_head: 1.4, ..w.weapons[1] };
        w.weapons[3] = Weapon { cost: 700.0, damage: 85.0, head: 3.2, mag: 8.0, reserve: 72.0, pvp_damage: 36.0, pvp_head: 1.9, ..w.weapons[1] };
        w.weapons[4] = Weapon { cost: 900.0, damage: 26.0, head: 2.0, mag: 32.0, reserve: 192.0, auto: 1.0, gap: 0.078, pvp_damage: 14.0, pvp_head: 1.7, ..w.weapons[1] };
        w.weapons_up[1] = Weapon { damage: 95.0, mag: 18.0, reserve: 162.0, ammo_cost: 2000.0, splash: 2.2, chain: 1.0, chain_range: 3.5, pvp_damage: 32.0, ..w.weapons[1] };
        w.weapons_up[2] = Weapon { damage: 62.0, mag: 4.0, reserve: 96.0, pellets: 12.0, ammo_cost: 2500.0, pvp_damage: 15.0, ..w.weapons[2] };
        w.ladder[..4].copy_from_slice(&[1, 2, 3, 4]);
        let solid = |x1, z1, x2, z2, y2| MBox { x1, z1, x2, z2, y1: 0.0, y2, flags: MOVE | BULLET, full: MOVE | BULLET, tag: 0 };
        let boxes = [
            solid(9.9, 9.9, 13.9, 10.1, 4.0),
            solid(16.1, 9.9, 20.1, 10.1, 4.0),
            solid(13.9, 9.9, 16.1, 10.1, 0.95),
            solid(9.9, 19.9, 20.1, 20.1, 4.0),
            solid(9.9, 10.0, 10.1, 20.0, 4.0),
            solid(19.9, 10.0, 20.1, 20.0, 4.0),
            solid(12.0, 14.0, 13.5, 15.5, 0.76),
            MBox { x1: 13.9, z1: 9.9, x2: 16.1, z2: 10.1, y1: 0.95, y2: 2.35, flags: MOVE | PLAYER_ONLY, full: MOVE | PLAYER_ONLY, tag: 0 },
        ];
        w.map.boxes[..boxes.len()].copy_from_slice(&boxes);
        w.map.n_boxes = boxes.len() as u32;
        w.map.n_move = boxes.len() as u32;
        w.map.open[0] = Opening { x: 15.0, z: 10.0, nx: 0.0, nz: 1.0, half: 1.1, active: 1, zone: 0, sky: 0, portone: 0 };
        w.map.n_open = 1;
        w.map.racks[0] = Rack { x: 10.2, z: 18.0, nx: 1.0, nz: 0.0, floor: 0, weapon: 2, dm_only: 0 };
        w.map.n_racks = 1;
        w.map.rooms[0] = Room { x1: 10.0, z1: 10.0, x2: 20.0, z2: 20.0, floor: 0, zone: 0 };
        w.map.n_rooms = 1;
        w.map.spawn = [
            [15.0, 17.0], [16.0, 17.0], [15.0, 18.0], [16.0, 18.0], [14.0, 17.0],
            [14.0, 18.0], [17.0, 17.0], [17.0, 18.0], [13.0, 17.0], [13.0, 18.0],
        ];
        w.nav.build(&w.map);
        w.site.gift = u32::MAX;
        site::reset(&mut w);
        w.m.authority = 1;
        w
    }

    #[test]
    fn a_match_plays_itself_until_defeat() {
        let mut w = test_world();
        enemy::join(&mut w, 0);
        enemy::start_match(&mut w, 7);
        let (mut torn, mut hurt, mut downs, mut ups, mut over) = (0, 0, 0, 0, false);
        for _ in 0..60 * 300 {
            w.cmd[0].view = w.m.tick * 16;
            player::step(&mut w, 0);
            enemy::tick(&mut w);
            for e in &w.events[..w.event_n as usize] {
                match e.kind {
                    ev::TORN => torn += 1,
                    ev::HURT => hurt += 1,
                    ev::DOWN => downs += 1,
                    ev::UP => ups += 1,
                    ev::OVER => over = true,
                    _ => {}
                }
            }
            w.event_n = 0;
        }
        assert_eq!(torn, 5, "i pannelli si strappano uno a uno");
        assert_eq!((downs, ups), (3, 2), "da soli ci si rialza due volte, la terza è finita");
        assert_eq!(hurt, 3 + 2 + 2, "da sano cade al terzo colpo, da appena rialzato al secondo");
        assert!(over && w.m.phase == phase::OVER);
    }

    #[test]
    fn wave_size_and_health_follow_the_design() {
        let c = test_world().cfg;
        let n: Vec<u32> = [1, 2, 5, 10, 18].iter().map(|w| enemy::wave_count(&c, *w, 1)).collect();
        assert_eq!(n, [9, 12, 20, 34, 56]);
        assert_eq!(enemy::wave_count(&c, 1, 4), 29);
        assert_eq!(enemy::wave_count(&c, 1, 6), 42);
        assert_eq!(enemy::wave_count(&c, 18, 4), 183);
        assert_eq!(enemy::wave_count(&c, 18, 6), 268);
        assert_eq!(enemy::alive_cap(1), 24);
        assert_eq!(enemy::alive_cap(2), 32);
        assert_eq!(enemy::alive_cap(4), 48);
        assert_eq!(enemy::alive_cap(6), 64);
        assert_eq!(enemy::wave_hp(&c, 1), 90.0);
        assert_eq!(enemy::wave_hp(&c, 10), 405.0);
        assert!((enemy::wave_hp(&c, 12) - 405.0 * 1.15 * 1.15).abs() < 0.1);
        assert!(enemy::wave_hp(&c, 18) > 1200.0);
    }

    #[test]
    fn six_players_can_join_step_and_finish_a_match() {
        let mut w = test_world();
        for i in 0..MAX_PLAYERS {
            enemy::join(&mut w, i);
        }
        enemy::start_match(&mut w, 42);
        assert_eq!(w.joined, [1; MAX_PLAYERS]);
        for i in 0..MAX_PLAYERS {
            assert_eq!(w.players[i].alive, life::UP);
            assert_eq!([w.players[i].x, w.players[i].z], w.map.spawn[i]);
            for j in i + 1..MAX_PLAYERS {
                assert_ne!(w.map.spawn[i], w.map.spawn[j]);
            }
            w.cmd[i].view = w.m.tick * 16;
            player::step(&mut w, i);
        }
        enemy::begin_wave(&mut w, 1);
        assert_eq!(w.m.to_spawn, enemy::wave_count(&w.cfg, 1, MAX_PLAYERS as u32));
        for i in 0..MAX_PLAYERS - 1 {
            w.players[i].alive = life::DOWN;
        }
        enemy::tick(&mut w);
        assert_eq!(w.m.phase, phase::WAVE);
        w.players[MAX_PLAYERS - 1].alive = life::DEAD;
        enemy::tick(&mut w);
        assert_eq!(w.m.phase, phase::OVER);
    }

    #[test]
    fn a_slower_tempo_stretches_the_lunge_without_shortening_it() {
        // Balzo della Folata a vuoto: secondi di carica, secondi in volo, metri percorsi.
        let leap = |tempo: f32| -> (f32, f32, f32) {
            let mut w = test_world();
            w.cfg.tempo = tempo;
            enemy::join(&mut w, 0);
            enemy::start_match(&mut w, 1);
            (w.players[0].x, w.players[0].z) = (15.0, 18.0);
            let en = &mut w.en;
            (en.state[0], en.kind[0], en.back[0], en.timer[0], en.hp[0], en.max[0]) = (st::WINDUP, kind::FOLATA, st::LUNGE, 0.36, 100.0, 100.0);
            (en.x[0], en.z[0], en.target[0]) = (15.0, 12.0, 0);
            let (mut load, mut fly, mut from) = (0.0, 0.0, 0.0);
            for _ in 0..240 {
                enemy::tick(&mut w);
                match w.en.state[0] {
                    st::WINDUP => (load, from) = (load + DT, w.en.z[0]),
                    st::LUNGE => fly += DT,
                    _ => break,
                }
            }
            (load, fly, w.en.z[0] - from)
        };
        let (full, slow) = (leap(1.0), leap(0.8));
        assert!((slow.0 / full.0 - 1.25).abs() < 0.08 && (slow.1 / full.1 - 1.25).abs() < 0.08, "tempi {full:?} {slow:?}");
        assert!(full.2 > 2.0 && (slow.2 / full.2 - 1.0).abs() < 0.08, "distanza {full:?} {slow:?}");
    }

    #[test]
    fn base_enemies_have_two_speeds_and_all_run_from_wave_six() {
        // Per ondata: quanti Brinati di base nascono e quanti corrono.
        let count = |wave: u32, players: usize| -> (usize, usize) {
            let mut w = test_world();
            for i in 0..players {
                enemy::join(&mut w, i);
            }
            enemy::start_match(&mut w, 42);
            enemy::begin_wave(&mut w, wave);
            while w.m.to_spawn > 0 && (w.m.alive as usize) < enemy::alive_cap(players as u32) {
                w.m.spawn_t = 0.0;
                enemy::tick(&mut w);
            }
            let near = |v: f32, base: f32| (v / base - 1.0).abs() < 0.081;
            let speeds: Vec<f32> = (0..MAX_ENEMIES).filter(|e| w.en.state[*e] != st::FREE && w.en.kind[*e] == kind::BRINATO).map(|e| w.en.speed[e]).collect();
            assert!(speeds.iter().all(|v| near(*v, w.cfg.slow) || near(*v, w.cfg.run)), "ondata {wave}: solo due velocità, {speeds:?}");
            (speeds.len(), speeds.iter().filter(|v| near(**v, w.cfg.run)).count())
        };
        for players in [1, 4, 6] {
            let share: Vec<f32> = (1..=8).map(|wave| count(wave, players)).map(|(all, fast)| fast as f32 / all as f32).collect();
            assert!(share[0] > 0.0 && share[0] < 0.25, "prima ondata quasi tutta lenta: {share:?}");
            assert!(share.windows(2).all(|s| s[1] >= s[0]), "i veloci non calano mai: {share:?}");
            assert!(share[4] < 1.0 && share[5..].iter().all(|s| *s == 1.0), "tutti veloci dalla sesta: {share:?}");
        }
    }

    #[test]
    fn enemy_categories_spawn_progressively() {
        let spawn_kinds = |wave: u32| -> Vec<u32> {
            let mut w = test_world();
            enemy::join(&mut w, 0);
            enemy::start_match(&mut w, 42);
            enemy::begin_wave(&mut w, wave);
            let mut kinds = Vec::new();
            let mut prev_alive = 0usize;
            for _ in 0..60 * 30 {
                w.m.spawn_t = 0.0;
                enemy::tick(&mut w);
                let alive = w.en.state.iter().filter(|s| **s != st::FREE).count();
                if alive > prev_alive {
                    for e in 0..MAX_ENEMIES {
                        if w.en.state[e] != st::FREE && w.en.timer[e] <= 0.0 && w.en.state[e] == st::OUTSIDE {
                            // count by scanning newly spawned slots
                        }
                    }
                }
                prev_alive = alive;
                if w.m.to_spawn == 0 || w.m.alive as usize >= enemy::alive_cap(1) {
                    break;
                }
            }
            for e in 0..MAX_ENEMIES {
                if w.en.state[e] != st::FREE {
                    kinds.push(w.en.kind[e]);
                }
            }
            kinds
        };
        let w1 = spawn_kinds(1);
        assert!(!w1.is_empty() && w1.iter().all(|k| *k == kind::BRINATO), "ondata 1: solo Brinato");
        let w5 = spawn_kinds(5);
        assert!(w5.iter().any(|k| *k == kind::FOLATA), "ondata 5: deve comparire Folata");
        assert!(w5.iter().all(|k| *k != kind::ZAMPOGNARO), "ondata 5: nessuno Zampognaro");
        let w8 = spawn_kinds(8);
        assert!(w8.iter().any(|k| *k == kind::ZAMPOGNARO), "ondata 8: deve comparire Zampognaro");
        assert!(w8.iter().filter(|k| **k == kind::ZAMPOGNARO).count() <= 1, "ondata 8: cap vivi 1 Zampognaro");
    }

    #[test]
    fn folata_lunges_and_zampognaro_buffs_allies() {
        let mut w = test_world();
        enemy::join(&mut w, 0);
        enemy::start_match(&mut w, 13);
        w.m.phase = phase::WAVE;
        w.m.wave = 8;
        w.m.to_spawn = 0;
        // Posiziona il giocatore al centro della stanza
        w.players[0].x = 15.0;
        w.players[0].z = 15.0;
        w.players[0].alive = life::UP;
        w.players[0].hp = 100.0;

        // Folata a 2.8 m: deve preparare e poi eseguire LUNGE
        w.en.state[0] = st::CHASE;
        w.en.kind[0] = kind::FOLATA;
        w.en.x[0] = 15.0;
        w.en.z[0] = 12.2;
        w.en.hp[0] = 100.0;
        w.en.max[0] = 100.0;
        w.en.speed[0] = 5.4;
        w.en.skill_t[0] = 0.0;

        // Zampognaro vicino a un Brinato: deve entrare in CHANT e buffare il Brinato
        w.en.state[1] = st::CHASE;
        w.en.kind[1] = kind::ZAMPOGNARO;
        w.en.x[1] = 17.5;
        w.en.z[1] = 17.5;
        w.en.hp[1] = 300.0;
        w.en.max[1] = 300.0;
        w.en.speed[1] = 2.1;
        w.en.skill_t[1] = 0.0;

        w.en.state[2] = st::CHASE;
        w.en.kind[2] = kind::BRINATO;
        w.en.x[2] = 18.5;
        w.en.z[2] = 17.5;
        w.en.hp[2] = 100.0;
        w.en.max[2] = 100.0;
        w.en.speed[2] = 2.0;

        let (mut saw_lunge, mut saw_chant, mut saw_buff) = (false, false, false);
        for _ in 0..80 {
            enemy::tick(&mut w);
            if w.en.state[0] == st::LUNGE { saw_lunge = true; }
            if w.en.state[1] == st::CHANT { saw_chant = true; }
            if w.en.buff[2] > 0.0 { saw_buff = true; }
        }
        assert!(saw_lunge, "la Folata deve eseguire il balzo LUNGE");
        assert!(saw_chant, "lo Zampognaro deve entrare in CHANT");
        assert!(saw_buff, "lo Zampognaro deve buffare il Brinato vicino");
    }

    #[test]
    fn enemy_hitboxes_scale_by_kind() {
        let mut w = test_world();
        let o = [0.0, 1.88, 0.0];
        let d = [0.0, 0.0, -1.0];
        w.view.state[0] = st::CHASE;
        w.view.x[0] = 0.0;
        w.view.y[0] = 0.0;
        w.view.z[0] = -3.0;

        w.view.kind[0] = kind::FOLATA;
        assert!(ray::enemy(&w.view, 0, o, d).is_none(), "a 1.88 m si passa sopra la testa della Folata");
        w.view.kind[0] = kind::ZAMPOGNARO;
        let hit = ray::enemy(&w.view, 0, o, d);
        assert!(matches!(hit, Some((_, true))), "a 1.88 m si colpisce in testa lo Zampognaro");
    }

    #[test]
    fn deathmatch_rules_combat_respawn_reset_traps_and_tiebreak() {
        let mut w = test_world();
        w.m.mode = mode::DEATHMATCH;
        // Aggiungi una timbratrice e una trappola Luminarie per verificare che timbratrice sia disabilitata e trappola funzioni.
        w.map.points[0] = Point { x: 10.3, z: 12.0, nx: 1.0, nz: 0.0, floor: 0, kind: 3, arg: 1, room: 0 };
        w.map.points[1] = Point { x: 10.3, z: 15.0, nx: 1.0, nz: 0.0, floor: 0, kind: 4, arg: 0, room: 0 };
        w.map.n_points = 2;
        enemy::join(&mut w, 0);
        enemy::join(&mut w, 1);
        enemy::start_match(&mut w, 77);

        assert_eq!(w.m.phase, phase::WAVE);
        assert_eq!(w.m.timer, 300.0);
        assert_eq!(w.site.zones, u32::MAX);
        assert_eq!(w.site.lit, u32::MAX);
        for i in 0..2 {
            assert_eq!(w.players[i].alive, life::UP);
            assert!([2, 3, 4].contains(&w.players[i].weapon[0]), "primaria casuale fra 2,3,4: {}", w.players[i].weapon[0]);
            assert_eq!(w.players[i].weapon[1], 1, "secondaria = pistola");
            assert_eq!(w.players[i].kwh, 0, "0 kWh allo spawn");
            assert_eq!(w.players[i].safe, 0.0, "nessuna protezione allo spawn");
        }
        // La timbratrice non è selezionabile in Deathmatch.
        (w.players[0].x, w.players[0].z) = (10.8, 12.0);
        assert_ne!(site::target(&w, &w.players[0]).0, site::what::BADGE);

        // Posiziona 0 e 1 di fronte per uno scontro a fuoco con Abete (36 body, 68.4 testa).
        (w.players[0].x, w.players[0].z, w.players[0].weapon[0], w.players[0].mag[0]) = (15.0, 17.0, 3, 8);
        (w.players[1].x, w.players[1].z, w.players[1].kwh, w.players[1].weapon[0]) = (15.0, 14.0, 1200, 3);
        w.players[1].score = 2; // punti già accumulati da 1 devono restare dopo la morte!
        w.stats[1].last_kill = 10;
        enemy::remember(&mut w);

        // Due colpi alla testa di 0 eliminano 1 istantaneamente (niente stato a terra).
        let head_pitch = -((EYE - 1.62f32).atan2(3.0) / std::f32::consts::TAU * 65536.0) as i32;
        for _ in 0..2 {
            w.players[0].cooldown = 0.0;
            w.players[0].prev = 0;
            w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: head_pitch, view: w.m.tick * 16 };
            player::step(&mut w, 0);
            enemy::tick(&mut w);
        }
        assert_eq!(w.players[1].alive, life::DEAD, "morte istantanea a 0 HP");
        assert!(w.players[1].respawn > 2.5 && w.players[1].respawn <= 3.0);
        assert_eq!(w.players[0].score, 1, "1 punto per uccisione");
        assert_eq!(w.players[0].kwh, 20 + 20 + 400, "20 per colpo + 400 per headshot");
        assert_eq!(w.en.state.iter().filter(|s| **s != st::FREE).count(), 0, "nessun Brinato");

        // Dopo 3 secondi 1 rinasce perdendo kWh e armi, ma mantenendo i 2 punti.
        for _ in 0..185 {
            enemy::tick(&mut w);
        }
        assert_eq!(w.players[1].alive, life::UP);
        assert_eq!(w.players[1].kwh, 0, "alla morte si perdono i kWh");
        assert_eq!(w.players[1].score, 2, "i punti delle uccisioni restano");
        assert_eq!(w.players[1].weapon[1], 1, "secondaria sempre pistola");
        assert_eq!(w.players[1].safe, 0.0, "nessuna protezione al respawn");

        // Trappola Luminarie rallenta e danneggia gli avversari nella stanza, ma non chi l'ha attivata.
        w.players[0].kwh = 1000;
        (w.players[0].x, w.players[0].z, w.players[0].prev) = (10.9, 15.0, 0);
        (w.players[1].x, w.players[1].z, w.players[1].hp) = (14.0, 15.0, 100.0);
        w.cmd[0] = Cmd { buttons: btn::USE, yaw: 16384, pitch: 0, view: w.m.tick * 16 };
        player::step(&mut w, 0);
        assert!(w.site.trap_t[site::trap::LIGHTS] > 0.0);
        assert!(w.players[1].hp < 100.0 && w.players[1].slow > 0.0, "trappola danneggia e rallenta avversario");
        assert_eq!(w.players[0].hp, 100.0, "attivatore immune alla propria trappola");
        assert_eq!(w.players[0].slow, 0.0);

        // Spareggio: 0 fa la seconda uccisione più tardi di 1 -> parità 2-2, vince 0 (ultima uccisione)!
        w.players[0].score = 2;
        w.stats[0].last_kill = 500;
        w.stats[1].last_kill = 100;
        assert_eq!(enemy::dm_winner(&w), Some(0));

        // Scade il tempo -> fine partita.
        w.m.timer = 0.01;
        enemy::tick(&mut w);
        assert_eq!(w.m.phase, phase::OVER);
    }

    #[test]
    fn gun_game_climbs_one_weapon_per_kill_until_the_ladder_ends() {
        let mut w = test_world(); // scala: 1, 2, 3, 4
        w.m.mode = mode::GUN_GAME;
        for i in 0..3 {
            enemy::join(&mut w, i);
        }
        enemy::start_match(&mut w, 5);
        assert_eq!((w.m.phase, w.m.timer), (phase::WAVE, 600.0));
        let p = w.players[0];
        assert_eq!((p.weapon, p.mag, p.reserve, p.grenades, p.kwh, p.score), ([1, 0], [10, 0], [90, 0], 0, 0, 0), "si parte dalla prima arma e basta");
        let alive = |w: &mut World, i: usize| {
            w.players[i].alive = life::UP;
            w.players[i].hp = 100.0;
        };

        // Davanti a una rastrelliera non si compra niente.
        (w.players[0].x, w.players[0].z, w.players[0].kwh) = (10.8, 18.0, 5000);
        assert_eq!(site::target(&w, &w.players[0]).0, site::what::NONE);
        w.players[0].kwh = 0;

        // Un'uccisione con l'arma giusta: arma dopo, piena e in mano. Niente energia, niente arma a terra.
        w.players[0].cooldown = 1.0;
        assert!(enemy::hurt_player(&mut w, 0, 1, 200.0, false, 1, 15.0, 15.0));
        let p = w.players[0];
        assert_eq!((p.score, p.weapon, p.mag[0], p.reserve[0], p.slot, p.kwh, p.cooldown), (1, [2, 0], 2, 40, 0, 0, 0.0));
        assert_eq!(w.stats[0].kills, 1);
        assert!(w.wdrops.iter().all(|d| d.ttl <= 0.0));

        // Lo stesso colpo che ne uccide un altro, o un razzo partito prima, non fa salire due volte.
        assert!(enemy::hurt_player(&mut w, 0, 2, 200.0, false, 1, 15.0, 15.0));
        assert_eq!((w.players[0].score, w.stats[0].kills), (1, 2));

        // La torcia non fa salire, ma chi la subisce scende di uno e rinasce con l'arma di prima. Sotto la prima non si va.
        alive(&mut w, 1);
        w.event_n = 0;
        assert!(enemy::hurt_player(&mut w, 1, 0, 200.0, false, player::TORCH, 15.0, 15.0));
        assert_eq!((w.players[0].score, w.players[1].score), (0, 0));
        assert!(w.events[..w.event_n as usize].iter().any(|e| e.kind == ev::LADDER && e.a == 0 && e.b == 1 << 8));
        for _ in 0..185 {
            enemy::tick(&mut w);
        }
        assert_eq!((w.players[0].alive, w.players[0].weapon[0]), (life::UP, 1));
        assert!(enemy::hurt_player(&mut w, 1, 0, 200.0, false, player::TORCH, 15.0, 15.0));
        assert_eq!(w.players[0].score, 0);

        // Anche chi si elimina da solo scende.
        alive(&mut w, 0);
        w.players[0].score = 3;
        assert!(enemy::hurt_player(&mut w, 0, 0, 200.0, false, 9, 15.0, 15.0));
        assert_eq!(w.players[0].score, 2);

        // La ricarica non consuma la riserva.
        for _ in 0..185 {
            enemy::tick(&mut w);
        }
        assert_eq!(w.players[0].weapon[0], 3);
        w.players[0].mag[0] = 0;
        for _ in 0..180 {
            w.cmd[0] = Cmd { buttons: 0, yaw: 0, pitch: 0, view: w.m.tick * 16 };
            player::step(&mut w, 0);
            enemy::tick(&mut w);
        }
        assert_eq!((w.players[0].mag[0], w.players[0].reserve[0]), (8, 72));

        // L'ultimo posto è la torcia: niente in mano, e il grilletto dà il colpo.
        w.ladder[4] = player::TORCH;
        w.players[0].score = 3;
        alive(&mut w, 1);
        assert!(enemy::hurt_player(&mut w, 0, 1, 200.0, false, 4, 15.0, 15.0));
        let p = w.players[0];
        assert_eq!((p.score, p.weapon, p.mag, p.reserve, p.slot), (4, [0, 0], [0, 0], [0, 0], 0));
        alive(&mut w, 1);
        w.players[1].score = 2;
        for i in 0..2 {
            (w.players[i].x, w.players[i].z, w.players[i].y, w.players[i].floor) = (15.0, 19.0 - i as f32, 0.0, 0);
        }
        for t in 0..90 {
            w.cmd[0] = Cmd { buttons: if t % 2 == 0 { btn::FIRE } else { 0 }, yaw: 0, pitch: 0, view: w.m.tick * 16 };
            player::step(&mut w, 0);
            enemy::tick(&mut w);
        }
        assert_eq!((w.players[1].alive, w.players[0].score, w.players[1].score), (life::DEAD, 5, 2), "due colpi di torcia completano la scala");
        w.ladder[4] = 0;

        // Con l'ultima arma si vince: per un attimo si resta in campo senza più danni, poi è finita.
        w.players[0].score = 3;
        alive(&mut w, 1);
        alive(&mut w, 2);
        assert!(enemy::hurt_player(&mut w, 0, 1, 200.0, false, 4, 15.0, 15.0));
        assert_eq!(w.players[0].score, 4);
        assert!(!enemy::hurt_player(&mut w, 2, 0, 200.0, false, player::TORCH, 15.0, 15.0), "chi ha vinto non può più scendere");
        w.event_n = 0;
        enemy::tick(&mut w);
        assert_eq!(w.m.phase, phase::WAVE);
        for _ in 0..60 {
            enemy::tick(&mut w);
        }
        assert_eq!(w.m.phase, phase::OVER);
        assert!(w.events[..w.event_n as usize].iter().any(|e| e.kind == ev::OVER && e.a == 0));
    }

    #[test]
    fn crouch_slide_precision_and_pvp_hitbox() {
        let mut w = test_world();
        w.m.mode = mode::DEATHMATCH;
        enemy::join(&mut w, 0);
        enemy::join(&mut w, 1);
        enemy::start_match(&mut w, 123);
        (w.players[0].x, w.players[0].z, w.players[0].yaw) = (15.0, 18.0, 0);
        (w.players[1].x, w.players[1].z, w.players[1].yaw) = (15.0, 14.5, 0);
        w.players[0].weapon[0] = 4; // Sonaglio (spread + bloom)
        w.players[0].mag[0] = 32;

        // 1) Accovacciamento rallenta e migliora il bloom
        for _ in 0..30 {
            w.cmd[0] = Cmd { buttons: btn::FWD | btn::CROUCH, yaw: 0, pitch: 0, view: w.m.tick * 16 };
            player::step(&mut w, 0);
            enemy::tick(&mut w);
        }
        assert!(w.players[0].crouch > 0.99);
        assert!(w.players[0].vx.hypot(w.players[0].vz) < w.cfg.walk * 0.65);

        // 2) Scatto da accovacciato rialza, poi accovacciati in scatto avvia la scivolata
        for _ in 0..35 {
            w.cmd[0] = Cmd { buttons: btn::FWD | btn::SPRINT, yaw: 0, pitch: 0, view: w.m.tick * 16 };
            player::step(&mut w, 0);
            enemy::tick(&mut w);
        }
        assert!(w.players[0].crouch < 0.05 && w.players[0].running != 0);
        (w.players[0].x, w.players[0].z) = (15.0, 18.0);
        w.cmd[0] = Cmd { buttons: btn::FWD | btn::SPRINT | btn::CROUCH, yaw: 0, pitch: 0, view: w.m.tick * 16 };
        player::step(&mut w, 0);
        assert!(w.players[0].slide_t > 0.4, "scivolata avviata da scatto");
        let slide_spd = w.players[0].vx.hypot(w.players[0].vz);
        assert!(slide_spd > w.cfg.sprint, "spinta scivolata sopra lo scatto: {slide_spd}");

        // 3) Hitbox PvP abbassata quando 1 è accovacciato
        (w.players[1].x, w.players[1].z, w.players[1].crouch) = (15.0, 14.5, 1.0);
        enemy::remember(&mut w);
        let cur = w.phist[w.m.tick as usize % HISTORY];
        w.pview = cur;
        assert!(ray::player(&w.pview, 1, [15.0, 1.62, 18.0], [0.0, 0.0, -1.0]).is_none(), "colpo a quota testa in piedi passa sopra chi è accovacciato");
        assert!(matches!(ray::player(&w.pview, 1, [15.0, 1.06, 18.0], [0.0, 0.0, -1.0]), Some((_, true))), "colpo a 1,06 m colpisce in testa chi è accovacciato");
    }

    #[test]
    fn dm_and_tdm_weapon_drops_on_death_pickup_upgrade_ammo_and_30s_ttl() {
        let mut w = test_world();
        w.m.mode = mode::TEAM_DEATHMATCH;
        enemy::join(&mut w, 0);
        enemy::join(&mut w, 1);
        enemy::join(&mut w, 2);
        w.players[0].team = 0;
        w.players[1].team = 0;
        w.players[2].team = 1;
        enemy::start_match(&mut w, 321);

        // 1) Giocatore 2 (Blu) muore impugnando Schiaccianoci potenziato con munizioni residue (3/40).
        (w.players[2].x, w.players[2].z, w.players[2].y, w.players[2].floor) = (15.0, 15.0, 0.0, 0);
        w.players[2].weapon = [2, 1];
        w.players[2].upgraded = [1, 0];
        w.players[2].mag = [3, 10];
        w.players[2].reserve = [40, 90];
        w.players[2].slot = 0;
        w.event_n = 0;
        assert!(enemy::hurt_player(&mut w, 0, 2, 200.0, false, 3, 15.0, 18.0));
        assert_eq!(w.players[2].alive, life::DEAD);
        let d = w.wdrops[0];
        assert_eq!((d.weapon, d.upgraded, d.mag, d.reserve), (2, 1, 3, 40));
        assert!((d.ttl - WEAPON_DROP_TTL).abs() < 0.01, "attiva per 30 secondi");
        assert!(w.events[..w.event_n as usize].iter().any(|e| e.kind == ev::WEAPON_DROP && e.a == 2 && e.b == (2 | 128)));

        // Giocatore 0 (Rossa) con Abete + Fusibile guarda l'arma e preme F: sostituisce lo slot attivo con lo Schiaccianoci potenziato!
        w.players[0].weapon = [3, 1];
        w.players[0].upgraded = [0, 0];
        w.players[0].slot = 0;
        (w.players[0].x, w.players[0].z, w.players[0].y, w.players[0].floor, w.players[0].prev) = (15.0, 15.8, 0.0, 0, 0);
        assert_eq!(site::target(&w, &w.players[0]), (site::what::WEAPON_DROP, 0));
        w.event_n = 0;
        w.cmd[0] = Cmd { buttons: btn::USE, yaw: 0, pitch: 0, view: w.m.tick * 16 };
        player::step(&mut w, 0);
        assert_eq!((w.players[0].weapon[0], w.players[0].upgraded[0], w.players[0].mag[0], w.players[0].reserve[0]), (2, 1, 3, 40));
        assert_eq!(w.wdrops[0].ttl, 0.0, "rimossa da terra dopo la raccolta");
        assert!(w.events[..w.event_n as usize].iter().any(|e| e.kind == ev::WEAPON_TAKE && e.a == 0 && e.b == (2 | 128)));

        // 2) Se la vittima impugnava il Fusibile base, cade l'arma nell'altro slot; se era a secco garantisce almeno 1 caricatore.
        w.players[1].alive = life::UP;
        w.players[1].hp = 100.0;
        (w.players[1].x, w.players[1].z, w.players[1].y, w.players[1].floor) = (16.0, 15.0, 0.0, 0);
        w.players[1].weapon = [4, 1]; // Sonaglio (mag 32) + Fusibile base
        w.players[1].upgraded = [0, 0];
        w.players[1].mag = [2, 10];
        w.players[1].reserve = [5, 90]; // totale 7 < 32 -> deve garantire 32/0
        w.players[1].slot = 1; // impugna Fusibile base!
        assert!(enemy::hurt_player(&mut w, 2, 1, 200.0, false, 3, 16.0, 18.0));
        assert_eq!((w.wdrops[0].weapon, w.wdrops[0].upgraded, w.wdrops[0].mag, w.wdrops[0].reserve), (4, 0, 32, 0));

        // Un compagno di squadra (giocatore 0, stessa squadra Rossa di 1) che ha già Sonaglio non pieno raccoglie le munizioni!
        w.players[0].weapon = [4, 1];
        w.players[0].upgraded = [0, 0];
        w.players[0].mag = [32, 10];
        w.players[0].reserve = [100, 90];
        (w.players[0].x, w.players[0].z, w.players[0].prev) = (16.0, 15.8, 0);
        w.cmd[0] = Cmd { buttons: btn::USE, yaw: 0, pitch: 0, view: w.m.tick * 16 };
        player::step(&mut w, 0);
        assert_eq!(w.players[0].reserve[0], 132, "munizioni aggiunte al proprio Sonaglio");
        assert_eq!(w.wdrops[0].ttl, 0.0);

        // 3) Se la vittima aveva SOLO il Fusibile base non potenziato, non cade nulla; se era potenziato (Cortocircuito) invece cade!
        w.players[1].alive = life::UP;
        w.players[1].hp = 100.0;
        w.players[1].weapon = [1, 0];
        w.players[1].upgraded = [0, 0];
        w.players[1].slot = 0;
        assert!(enemy::hurt_player(&mut w, 2, 1, 200.0, false, 3, 16.0, 18.0));
        assert!(w.wdrops.iter().all(|d| d.ttl <= 0.0), "Fusibile base non cade");

        w.players[1].alive = life::UP;
        w.players[1].hp = 100.0;
        w.players[1].weapon = [1, 0];
        w.players[1].upgraded = [1, 0]; // Cortocircuito potenziato
        w.players[1].mag = [12, 0];
        w.players[1].reserve = [50, 0];
        assert!(enemy::hurt_player(&mut w, 2, 1, 200.0, false, 3, 16.0, 18.0));
        assert_eq!((w.wdrops[0].weapon, w.wdrops[0].upgraded, w.wdrops[0].mag, w.wdrops[0].reserve), (1, 1, 12, 50));

        // 4) Dopo 30 secondi l'arma sparisce automaticamente.
        for _ in 0..(29 * 60) {
            site::tick(&mut w);
        }
        assert!(w.wdrops[0].ttl > 0.5 && w.wdrops[0].ttl < 1.5, "ancora attiva a 29 s");
        for _ in 0..90 {
            site::tick(&mut w);
        }
        assert_eq!(w.wdrops[0].ttl, 0.0, "sparita dopo 30 s");
    }
}
