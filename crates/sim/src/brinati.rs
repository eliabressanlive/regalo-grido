//! Movimento dei Brinati: ventuno ossa per nemico, solo per il client.
//! Ogni stato indica una posa; quella vera la insegue, così nessun gesto scatta. Il passo si allunga con la velocità
//! e i piedi restano fermi a terra finché appoggiano: gambe e braccia li raggiungono da sole.

use crate::{foe_data::*, *};

type V3 = [f32; 3];
/// Colonne: dove finiscono gli assi x, y e z.
type Rot = [V3; 3];

/// Righe di tre numeri: passare da una posa all'altra è una media.
type Pose = [V3; 12];
/// Spostamento del bacino.
const HIP: usize = 0;
/// Inclinazione, torsione e rollio (negativo = in avanti): il petto si somma al bacino.
const PELVIS: usize = 1;
const CHEST: usize = 2;
/// Rispetto al corpo e non al petto: lo sguardo resta fermo anche quando il busto si muove.
const HEAD: usize = 3;
/// Polsi rispetto alla spalla, in lunghezze di braccio: verso fuori, su, dietro.
const HAND_S: usize = 4;
const HAND_D: usize = 5;
/// Asse del pugno sinistro (verso fuori, su, dietro) e direzione dell'arma nel destro.
const PALM: usize = 6;
const BLADE: usize = 7;
/// Caviglie da fermo rispetto al riposo: verso fuori, su, dietro.
const FOOT_S: usize = 8;
const FOOT_D: usize = 9;
/// Mascella, lunghezza dell'arma, mano sinistra sull'asta.
const MISC: usize = 10;
/// Quanto contano i passi; il resto è libero.
const GAIT: usize = 11;

/// Dove cominciano gli arti nella lista delle ossa di `foe_data`.
const ARM_S: usize = 4;
const ARM_D: usize = 7;
const LEGS: usize = 10;
const WEAPON: usize = 16;
const SCARF: usize = 17;
const FLAPS: usize = 18;

/// Memoria del movimento tra un fotogramma e l'altro.
#[derive(Clone, Copy)]
pub struct Foe {
    seen: u32,
    was: u32,
    /// Secondi nello stato attuale.
    pub since: f32,
    at: V3,
    pace: f32,
    pub stride: f32,
    dir: [f32; 2],
    hp: f32,
    hurt: f32,
    side: f32,
    sill: f32,
    /// Sciarpa: inclinazione avanti e di lato, poi le loro velocità.
    scarf: [f32; 4],
    pose: Pose,
}

/// Dove e come si vede un nemico adesso.
pub struct Look {
    pub kind: usize,
    pub state: u32,
    pub generation: u32,
    pub at: V3,
    pub yaw: f32,
    pub hp: f32,
    pub size: f32,
    pub seed: f32,
}

fn add(a: V3, b: V3, k: f32) -> V3 {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}
fn sub(a: V3, b: V3) -> V3 {
    add(a, b, -1.0)
}
fn dot(a: V3, b: V3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn len(a: V3) -> f32 {
    dot(a, a).sqrt()
}
fn norm(a: V3) -> V3 {
    add([0.0; 3], a, 1.0 / len(a).max(1e-6))
}
/// `a` senza la parte lungo il versore `d`.
fn flat(a: V3, d: V3) -> V3 {
    norm(add(a, d, -dot(a, d)))
}
fn mix(a: f32, b: f32, k: f32) -> f32 {
    a + (b - a) * k
}
fn step(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
fn turn(r: &Rot, v: V3) -> V3 {
    add(add(add([0.0; 3], r[0], v[0]), r[1], v[1]), r[2], v[2])
}
fn both(a: &Rot, b: &Rot) -> Rot {
    b.map(|c| turn(a, c))
}
/// Ry · Rx · Rz: per ciò che pende rx positivo va in avanti (-Z), per ciò che sale va indietro.
fn euler(a: V3) -> Rot {
    let ((sx, cx), (sy, cy), (sz, cz)) = (a[0].sin_cos(), a[1].sin_cos(), a[2].sin_cos());
    [
        [cy * cz + sy * sx * sz, cx * sz, -sy * cz + cy * sx * sz],
        [-cy * sz + sy * sx * cz, cx * cz, sy * sz + cy * sx * cz],
        [sy * cx, -sx, cy * cx],
    ]
}
/// Porta il versore `d0` su `d1` e, girandoci attorno, `r0` verso `r1`.
fn align(d0: V3, r0: V3, d1: V3, r1: V3) -> Rot {
    let (s0, s1) = (norm(cross(d0, r0)), norm(cross(d1, r1)));
    let (t0, t1) = (cross(s0, d0), cross(s1, d1));
    [0, 1, 2].map(|j| add(add(add([0.0; 3], s1, s0[j]), d1, d0[j]), t1, t0[j]))
}

/// Fronte e basso a riposo: il pugno chiuso punta l'arma in avanti con l'avambraccio che pende.
const FORWARD: V3 = [0.0, 0.0, -1.0];
const DOWN: V3 = [0.0, -1.0, 0.0];

struct Limb {
    upper: Rot,
    lower: Rot,
    joint: V3,
    end: V3,
}
/// Arto a due ossa: porta l'estremo da `root` a `goal` piegandosi verso `pole`. `bend` è il verso della piega a riposo.
fn limb(root: V3, goal: V3, rest: [V3; 3], bend: V3, pole: V3) -> Limb {
    let (u, l) = (sub(rest[1], rest[0]), sub(rest[2], rest[1]));
    let (a, b, d) = (len(u), len(l), sub(goal, root));
    let (far, dir) = (len(d).clamp((a - b).abs() + 0.03, (a + b) * 0.9985), norm(d));
    let side = flat(pole, dir);
    let ca = ((a * a + far * far - b * b) / (2.0 * a * far)).clamp(-1.0, 1.0);
    let up = add(add([0.0; 3], dir, ca), side, (1.0 - ca * ca).sqrt());
    let (joint, end) = (add(root, up, a), add(root, dir, far));
    // L'asse della piega è lo stesso per le due ossa: niente torsioni al gomito e al ginocchio.
    let (hinge, down) = (cross(dir, side), norm(sub(end, joint)));
    let twist = |d0: V3, d1: V3| align(d0, bend, d1, cross(hinge, d1));
    Limb { upper: twist(norm(u), up), lower: twist(norm(l), down), joint, end }
}

fn blend(a: &Pose, b: &Pose, k: f32) -> Pose {
    std::array::from_fn(|r| std::array::from_fn(|c| mix(a[r][c], b[r][c], k)))
}
/// Passa per tre pose senza fermarsi in quella di mezzo.
fn arc(a: &Pose, b: &Pose, c: &Pose, q: f32) -> Pose {
    let (x, y, z) = ((1.0 - q) * (1.0 - 2.0 * q), 4.0 * q * (1.0 - q), q * (2.0 * q - 1.0));
    std::array::from_fn(|r| std::array::from_fn(|i| a[r][i] * x + b[r][i] * y + c[r][i] * z))
}
/// Valore di una linea spezzata: coppie (istante, valore) in ordine.
fn along<const N: usize>(f: f32, keys: &[(f32, [f32; N])]) -> [f32; N] {
    let k = keys.partition_point(|q| q.0 <= f).clamp(1, keys.len() - 1);
    let (a, b) = (&keys[k - 1], &keys[k]);
    let t = ((f - a.0) / (b.0 - a.0)).clamp(0.0, 1.0);
    std::array::from_fn(|c| mix(a.1[c], b.1[c], t))
}

/// Al passo: il Brinato storto dal lato della galaverna, la Folata curva sulla racchetta, lo Zampognaro con l'otre sotto il braccio e il bastone in mano.
const WALK: [Pose; 3] = [
    [
        [0.0, -0.016, 0.0], [-0.03, 0.0, 0.03], [-0.14, 0.0, 0.08], [-0.05, 0.0, 0.12],
        [0.15, -0.97, -0.04], [0.36, -0.88, -0.18], [0.12, -0.15, -1.0], [0.30, -0.50, -0.82],
        [0.02, 0.0, -0.07], [0.05, 0.0, 0.08], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0],
    ],
    [
        [0.0, -0.115, 0.03], [-0.15, 0.0, 0.0], [-0.33, 0.0, 0.0], [-0.05, 0.0, 0.0],
        [0.26, -0.72, -0.48], [0.32, -0.72, 0.02], [0.2, 0.1, -1.0], [-0.10, 0.22, -0.97],
        [0.05, 0.0, -0.14], [0.06, 0.0, 0.16], [0.10, 1.0, 0.0], [1.0, 0.0, 0.0],
    ],
    [
        [0.0, -0.008, 0.0], [0.0, 0.0, 0.0], [-0.03, 0.0, 0.0], [-0.08, 0.0, 0.0],
        [-0.02, -0.56, -0.50], [0.42, -0.55, -0.50], [0.2, 0.6, -0.75], [0.04, 0.98, -0.12],
        [0.02, 0.0, -0.05], [0.04, 0.0, 0.06], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0],
    ],
];
/// Di corsa: busto in avanti e attrezzo largo; la Folata carica con la racchetta a due mani.
const RUN: [Pose; 3] = [
    [
        [0.0, -0.015, 0.0], [-0.07, 0.0, 0.02], [-0.21, 0.0, 0.06], [-0.05, 0.0, 0.08],
        [0.26, -0.66, -0.36], [0.50, -0.72, -0.02], [0.1, 0.2, -1.0], [0.60, -0.16, -0.72],
        [0.03, 0.0, -0.10], [0.05, 0.0, 0.12], [0.08, 1.0, 0.0], [1.0, 0.0, 0.0],
    ],
    [
        [0.0, -0.135, 0.03], [-0.17, 0.0, 0.0], [-0.36, 0.0, 0.0], [-0.05, 0.0, 0.0],
        [0.02, -0.52, -0.66], [0.34, -0.72, 0.18], [0.2, 0.1, -1.0], [-0.17, 0.12, -0.98],
        [0.05, 0.0, -0.14], [0.06, 0.0, 0.16], [0.20, 1.0, 1.0], [1.0, 0.0, 0.0],
    ],
    [
        [0.0, -0.02, 0.0], [-0.02, 0.0, 0.0], [-0.08, 0.0, 0.0], [-0.08, 0.0, 0.0],
        [-0.02, -0.56, -0.50], [0.42, -0.50, -0.50], [0.2, 0.6, -0.75], [0.06, 0.95, -0.30],
        [0.02, 0.0, -0.05], [0.04, 0.0, 0.06], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0],
    ],
];
/// Il colpo in tre momenti: caricato, all'impatto, a fondo corsa.
const BLOW: [[Pose; 3]; 3] = [
    [
        [
            [0.0, -0.03, 0.05], [0.0, -0.20, 0.0], [0.04, -0.42, 0.0], [-0.10, 0.06, 0.0],
            [0.02, -0.28, -0.82], [0.34, 0.66, 0.26], [0.3, 0.6, -0.7], [0.12, 0.82, 0.55],
            [0.05, 0.0, -0.26], [0.08, 0.0, 0.22], [0.34, 1.0, 0.0], [0.0, 0.0, 0.0],
        ],
        [
            [0.0, -0.07, -0.05], [-0.06, 0.06, 0.0], [-0.20, 0.08, 0.0], [-0.08, 0.0, 0.0],
            [0.30, -0.52, -0.40], [-0.10, 0.20, -0.96], [0.3, 0.2, -0.9], [-0.14, 0.24, -0.96],
            [0.05, 0.0, -0.32], [0.08, 0.0, 0.24], [0.30, 1.0, 0.0], [0.0, 0.0, 0.0],
        ],
        [
            [0.0, -0.10, -0.08], [-0.10, 0.20, 0.0], [-0.24, 0.40, 0.0], [-0.06, -0.05, 0.0],
            [0.48, -0.62, 0.25], [-0.62, -0.56, -0.60], [0.4, -0.2, -0.8], [-0.76, -0.40, -0.50],
            [0.05, 0.0, -0.34], [0.08, 0.0, 0.26], [0.12, 1.0, 0.0], [0.0, 0.0, 0.0],
        ],
    ],
    [
        [
            [0.0, -0.17, 0.04], [-0.14, -0.28, 0.0], [-0.34, -0.38, 0.0], [-0.08, 0.10, 0.0],
            [-0.10, -0.34, -0.80], [0.30, -0.66, 0.44], [0.2, 0.1, -1.0], [-0.06, 0.16, -0.98],
            [0.05, 0.0, -0.28], [0.08, 0.0, 0.28], [0.42, 1.0, 1.0], [0.0, 0.0, 0.0],
        ],
        [
            [0.0, -0.16, -0.08], [-0.16, 0.16, 0.0], [-0.36, 0.26, 0.0], [-0.02, 0.0, 0.0],
            [0.02, 0.04, -0.90], [0.02, 0.06, -0.96], [0.2, 0.1, -1.0], [-0.04, 0.05, -1.0],
            [0.05, 0.0, -0.40], [0.08, 0.0, 0.32], [0.46, 1.0, 1.0], [0.0, 0.0, 0.0],
        ],
        [
            [0.0, -0.18, -0.08], [-0.16, 0.12, 0.0], [-0.34, 0.20, 0.0], [-0.04, 0.0, 0.0],
            [0.02, -0.08, -0.84], [0.06, -0.16, -0.82], [0.2, 0.1, -1.0], [-0.05, 0.05, -1.0],
            [0.05, 0.0, -0.40], [0.08, 0.0, 0.32], [0.22, 1.0, 1.0], [0.0, 0.0, 0.0],
        ],
    ],
    [
        [
            [0.0, -0.01, 0.03], [0.0, -0.14, 0.0], [0.06, -0.34, 0.0], [-0.12, 0.05, 0.0],
            [-0.02, -0.56, -0.50], [0.26, 0.82, 0.10], [0.2, 0.6, -0.75], [0.10, 0.80, 0.58],
            [0.04, 0.0, -0.20], [0.06, 0.0, 0.18], [0.0, 1.0, 0.0], [0.0, 0.0, 0.0],
        ],
        [
            [0.0, -0.05, -0.04], [-0.04, 0.06, 0.0], [-0.12, 0.08, 0.0], [-0.12, 0.0, 0.0],
            [-0.02, -0.56, -0.50], [-0.05, 0.26, -0.96], [0.2, 0.6, -0.75], [-0.05, -0.20, -0.98],
            [0.04, 0.0, -0.26], [0.06, 0.0, 0.20], [0.0, 1.0, 0.0], [0.0, 0.0, 0.0],
        ],
        [
            [0.0, -0.07, -0.03], [-0.05, 0.18, 0.0], [-0.12, 0.34, 0.0], [-0.12, -0.04, 0.0],
            [-0.02, -0.56, -0.50], [-0.20, -0.50, -0.84], [0.2, 0.6, -0.75], [-0.28, -0.62, -0.73],
            [0.04, 0.0, -0.28], [0.06, 0.0, 0.22], [0.0, 1.0, 0.0], [0.0, 0.0, 0.0],
        ],
    ],
];
/// Braccia che pompano, torsione delle spalle, molleggio: al passo e di corsa.
const SWAY: [[[f32; 4]; 2]; 3] = [
    [[0.05, 0.07, 0.07, 0.010], [0.34, 0.16, 0.18, 0.036]],
    [[0.24, 0.05, 0.12, 0.018], [0.05, 0.05, 0.16, 0.050]],
    [[0.02, 0.10, 0.06, 0.008], [0.03, 0.12, 0.08, 0.014]],
];

/// Dall'avampiede alla caviglia, per una gamba da adulto: indietro e su.
const FOOT: [f32; 2] = [0.133, 0.068];
/// Caviglia in un ciclo del passo: avanti, su, inclinazione (positiva = punta in basso). Fino a `duty` il piede è fermo a terra.
fn footfall(p: f32, duty: f32, reach: f32, run: f32) -> V3 {
    let (push, strike) = (mix(0.62, 0.85, run), mix(0.26, 0.06, run));
    let (fwd, lift, tip) = if p < duty {
        let s = p / duty;
        (reach * (1.0 - 2.0 * s), 0.0, push * step(0.45, 1.0, s) - strike * (1.0 - s / 0.2).max(0.0))
    } else {
        let u = (p - duty) / (1.0 - duty);
        let slope = -2.0 * reach * ((1.0 - duty) / duty).min(1.1);
        let (u2, u3) = (u * u, u * u * u);
        let x = (2.0 * u3 - 3.0 * u2 + 1.0) * -reach + (u3 - 2.0 * u2 + u) * slope + (3.0 * u2 - 2.0 * u3) * reach + (u3 - u2) * slope;
        let high = (std::f32::consts::PI * u.powf(mix(0.9, 0.7, run))).sin();
        (x, mix(0.055, 0.24, run) * high, push * (1.0 - step(0.0, 0.6, u)) + run * 0.4 * high * (1.0 - u) - strike * step(0.6, 1.0, u))
    };
    // Il tallone si alza facendo perno sull'avampiede: la caviglia sale e avanza.
    let (s, c) = tip.max(0.0).sin_cos();
    [fwd + FOOT[0] - (FOOT[0] * c - FOOT[1] * s), lift + FOOT[1] * (c - 1.0) + FOOT[0] * s, tip]
}

/// La posa da inseguire e quanto in fretta.
fn target(foe: &Foe, l: &Look, run: f32, cfg: &Cfg) -> (Pose, f32) {
    let (k, t) = (l.kind, foe.since);
    let guard = blend(&WALK[k], &RUN[k], run);
    let windup = if k == 2 { 0.55 } else { cfg.windup };
    // `a` corre dall'inizio della carica alla fine del recupero: il colpo arriva quando scatta il danno.
    let blow = |a: f32, rest: f32| {
        let [high, hit, low] = &BLOW[k];
        let q = step(0.0, 1.0, (a / windup - 0.76) / 0.5);
        let p = if q > 0.0 { arc(high, hit, low, q) } else { blend(&guard, high, step(0.0, 0.6, a / windup)) };
        (blend(&p, &guard, step(windup + rest * 0.35, windup + rest, a)), mix(26.0, 70.0, step(0.6, 0.8, a / windup)))
    };
    match l.state {
        st::WINDUP => blow(t.min(windup * 1.02), 1.0),
        st::RECOVER if foe.was == st::LUNGE => {
            let mut p = BLOW[1][2];
            (p[HIP][1], p[FOOT_S][2], p[FOOT_D][2]) = (-0.26, -0.46, 0.44);
            (blend(&p, &guard, step(0.22, 0.65, t)), 24.0)
        }
        st::RECOVER => {
            let rest = [cfg.recover, 0.55, 0.95][k];
            blow(windup + t, rest)
        }
        st::LUNGE => {
            // Disteso dietro la punta della racchetta, una gamba avanti e l'altra che spinge.
            let mut p = BLOW[1][1];
            let up = (t / 0.32).min(1.0) * std::f32::consts::PI;
            (p[HIP], p[CHEST][0], p[MISC][0]) = ([0.0, 0.02 + 0.10 * up.sin(), -0.06], -0.40, 0.55);
            (p[FOOT_S], p[FOOT_D]) = ([0.02, 0.26 * up.sin() + 0.05, -0.44], [0.03, 0.12 + 0.12 * up.sin(), 0.60]);
            (p, 34.0)
        }
        st::TEAR => {
            let beat = (t * [1.35, 2.1, 0.75][k] + l.seed).fract();
            let mut p;
            match k {
                0 => {
                    // Abbatte l'attrezzo sulle assi e con l'altra mano tira.
                    let [high, hit, _] = &BLOW[0];
                    p = blend(high, hit, step(0.42, 0.56, beat) * (1.0 - step(0.72, 1.0, beat)));
                    p[HAND_S] = [0.05, 0.02 - 0.10 * step(0.5, 0.7, beat), -0.92 + 0.26 * step(0.5, 0.72, beat) * (1.0 - step(0.8, 1.0, beat))];
                    (p[PALM], p[FOOT_S][2], p[FOOT_D][2]) = ([0.2, 0.9, -0.3], -0.14, 0.20);
                }
                1 => {
                    let jab = step(0.35, 0.52, beat) * (1.0 - step(0.62, 1.0, beat));
                    p = blend(&BLOW[1][0], &BLOW[1][1], jab);
                    p[HEAD][2] = 0.10 * (t * 9.0 + l.seed).sin();
                }
                _ => {
                    // Una mano di gelo sul legno, con l'altra abbatte il bastone.
                    let [high, hit, _] = &BLOW[2];
                    p = blend(high, hit, step(0.42, 0.56, beat) * (1.0 - step(0.74, 1.0, beat)));
                    (p[HAND_S], p[PALM]) = ([0.02, 0.02, -0.90], [0.15, 1.0, -0.25]);
                    (p[FOOT_S][2], p[FOOT_D][2]) = (-0.16, 0.14);
                }
            }
            p[GAIT][0] = 0.0;
            (p, 30.0)
        }
        st::CLIMB => {
            // Un piede sul davanzale, accovacciato nel vano, poi giù dall'altra parte. `z` è dove sta il davanzale rispetto al corpo.
            let f = (t / (cfg.climb_secs * [1.0, 0.65, 1.2][k])).min(1.0);
            let (z, high) = (-0.6 + 1.5 * f, foe.sill.max(0.30) / 0.95);
            let lead = along(f, &[(0.0, [0.0, -0.55]), (0.08, [0.0, -0.55]), (0.24, [1.03, -0.22]), (0.34, [0.95, 0.0]), (0.58, [0.95, 0.02]), (0.78, [0.50, 0.55]), (0.95, [0.0, 0.92]), (1.0, [0.0, 0.95])]);
            let trail = along(f, &[(0.0, [0.0, -0.72]), (0.28, [0.0, -0.70]), (0.44, [0.78, -0.22]), (0.52, [1.05, 0.10]), (0.70, [0.0, 0.70]), (1.0, [0.0, 0.72])]);
            let body = along(f, &[(0.0, [-0.04, -0.10, -0.20]), (0.12, [-0.06, -0.16, -0.30]), (0.34, [0.34, -0.22, -0.40]), (0.46, [0.38, -0.20, -0.38]), (0.60, [0.17, -0.16, -0.34]), (0.72, [-0.06, -0.16, -0.32]), (0.84, [-0.12, -0.14, -0.28]), (1.0, [-0.05, -0.08, -0.20])]);
            let mut p = guard;
            (p[HIP], p[PELVIS][0], p[CHEST][0], p[HEAD][0]) = ([0.0, body[0] * if body[0] > 0.0 { mix(0.4, 1.0, step(0.3, 1.0, high)) } else { 1.0 }, 0.05], body[1], body[2], 0.0);
            (p[FOOT_D], p[FOOT_S]) = ([0.0, lead[0] * high, z - lead[1]], [0.02, trail[0] * high, z - trail[1]]);
            // La sinistra si tiene allo stipite finché il corpo è nel vano; un portone non ha niente da afferrare.
            let hold = step(0.0, 0.14, f) * (1.0 - step(0.50, 0.74, f)) * if foe.sill > 0.0 { 1.0 } else { 0.3 };
            p[HAND_S] = std::array::from_fn(|c| mix(p[HAND_S][c], [0.60, 0.10, (z * 1.6).clamp(-0.62, 0.35)][c], hold));
            (p[HAND_D], p[BLADE]) = ([0.32, -0.62, -0.36], if k == 1 { [0.02, 0.10, -1.0] } else { [0.24, 0.10, -0.96] });
            p[PALM] = std::array::from_fn(|c| mix(p[PALM][c], [0.2, 0.95, -0.2][c], hold));
            (p[MISC][2], p[GAIT][0]) = (0.0, 0.0);
            (p, 30.0)
        }
        st::DROP => {
            let falling = l.at[1] < foe.at[1] - 1e-3;
            let mut p = guard;
            if falling {
                // In aria: braccia alte, gambe raccolte.
                (p[HIP], p[PELVIS][0], p[CHEST][0], p[HEAD][0]) = ([0.0, 0.0, 0.0], 0.0, -0.10, -0.25);
                (p[HAND_S], p[HAND_D], p[BLADE]) = ([0.72, 0.40, -0.20], [0.55, 0.62, 0.05], [0.30, 0.90, 0.10]);
                (p[FOOT_S], p[FOOT_D]) = ([0.04, 0.24, -0.16], [0.05, 0.12, 0.14]);
            } else {
                // Accovacciato sul vetro del lucernario.
                (p[HIP], p[PELVIS][0], p[CHEST][0], p[HEAD][0]) = ([0.0, -0.44, 0.10], -0.25, -0.42, -0.30);
                (p[HAND_S], p[HAND_D], p[BLADE]) = ([0.22, -0.90, -0.42], [0.52, -0.50, -0.30], [0.70, 0.10, -0.55]);
                (p[FOOT_S], p[FOOT_D]) = ([0.06, 0.0, -0.20], [0.08, 0.0, 0.18]);
            }
            (p[MISC][2], p[GAIT][0]) = (0.0, 0.0);
            (p, 16.0)
        }
        st::CHANT => {
            // Suona: il braccio sinistro preme l'otre, la testa è china sul soffietto e il bastone batte il tempo a terra.
            let beat = (t / 0.6).fract();
            let lift = step(0.05, 0.50, beat) * (1.0 - step(0.60, 0.76, beat));
            let mut p = WALK[2];
            (p[HAND_S], p[HAND_D]) = ([-0.06, -0.60 + 0.07 * lift, -0.56], [0.46, -0.50 + 0.34 * lift, -0.52]);
            (p[HIP][1], p[CHEST], p[HEAD]) = (-0.035 * (1.0 - lift), [-0.10 + 0.07 * lift, 0.10, 0.04 - 0.08 * lift], [-0.20 + 0.08 * lift, 0.16, 0.06]);
            (p[GAIT][0], p[FOOT_S][2], p[FOOT_D][2]) = (0.0, -0.10, 0.12);
            (blend(&guard, &p, step(0.0, 0.35, t) * (1.0 - step(1.45, 1.85, t))), 20.0)
        }
        _ => {
            let mut p = guard;
            if foe.was == st::DROP {
                // Atterraggio: a terra con una mano, poi si rialza correndo.
                let low = (1.0 - t / 0.5).max(0.0).powi(2);
                p[HIP][1] -= 0.34 * low;
                p[CHEST][0] -= 0.42 * low;
                p[HAND_S] = std::array::from_fn(|c| mix(p[HAND_S][c], [0.25, -0.95, -0.35][c], low));
                p[HAND_D] = std::array::from_fn(|c| mix(p[HAND_D][c], [0.75, -0.20, 0.35][c], low));
            }
            (p, if foe.was == st::DROP && t < 0.2 { 40.0 } else { 11.0 })
        }
    }
}

/// Posizione e verso del nemico nel mondo.
struct Root {
    s: f32,
    c: f32,
    size: f32,
    at: V3,
}
impl Root {
    fn spin(&self, v: V3) -> V3 {
        [(self.c * v[0] + self.s * v[2]) * self.size, v[1] * self.size, (self.c * v[2] - self.s * v[0]) * self.size]
    }
    /// Matrice di pelle: l'osso ruota di `r` attorno al suo perno, che finisce in `at`.
    fn bone(&self, r: &Rot, at: V3, pivot: V3, grow: f32) -> [f32; 12] {
        let c = r.map(|a| add([0.0; 3], self.spin(a), grow));
        let t = add(self.at, self.spin(add(at, turn(r, pivot), -grow)), 1.0);
        [c[0][0], c[1][0], c[2][0], t[0], c[0][1], c[1][1], c[2][1], t[1], c[0][2], c[1][2], c[2][2], t[2]]
    }
}

/// Davanzale davanti a chi scavalca: 0 se l'ingresso è a tutta altezza.
fn sill(map: &Map, at: V3, yaw: f32) -> f32 {
    let (s, c) = yaw.sin_cos();
    [0.35, 0.5, 0.6, 0.75].iter().fold(0.0, |best: f32, d| {
        let (x, z) = (at[0] - s * d, at[2] - c * d);
        let hit = map.boxes[..map.n_boxes as usize].iter().filter(|b| b.flags & BULLET != 0 && b.x1 <= x && x <= b.x2 && b.z1 <= z && z <= b.z2 && b.y1 < at[1] + 0.3 && b.y2 > at[1] + 0.3);
        hit.fold(best, |h, b| h.max((b.y2 - at[1]).min(0.95)))
    })
}

/// Avanza il movimento di un nemico e ne scrive le ossa. Falso se lì non c'è nessuno.
pub fn animate(foe: &mut Foe, out: &mut [[f32; 12]], l: &Look, cfg: &Cfg, map: &Map, dt: f32) -> bool {
    let (k, p) = (l.kind, &PIVOTS[l.kind]);
    let key = l.state | (l.generation << 8);
    let fresh = foe.seen >> 8 != key >> 8 || foe.seen & 255 == st::FREE;
    if foe.seen != key {
        foe.was = if fresh { st::FREE } else { foe.seen & 255 };
        (foe.seen, foe.since) = (key, 0.0);
        if l.state == st::CLIMB {
            foe.sill = sill(map, l.at, l.yaw);
        }
    }
    if l.state == st::FREE {
        return false;
    }
    if fresh {
        (foe.at, foe.pace, foe.stride, foe.dir, foe.hp, foe.hurt, foe.scarf) = (l.at, 0.0, l.seed, [0.0, -1.0], l.hp, 0.0, [0.0; 4]);
    }
    foe.since += dt * cfg.tempo;

    // ---- Velocità e passo ----
    let (s, c) = l.yaw.sin_cos();
    let (dx, dz) = (l.at[0] - foe.at[0], l.at[2] - foe.at[2]);
    let walked = dx.hypot(dz).min(10.0 * dt.max(1e-3));
    let speed = walked / dt.max(1e-3);
    foe.pace += (speed - foe.pace) * (dt * 10.0).min(1.0);
    if speed > 0.15 {
        let (q, n) = ((dt * 9.0).min(1.0), 1.0 / dx.hypot(dz).max(1e-6));
        foe.dir[0] += ((c * dx - s * dz) * n - foe.dir[0]) * q;
        foe.dir[1] += ((s * dx + c * dz) * n - foe.dir[1]) * q;
    }
    let pace = foe.pace;
    let leg = p[LEGS][1] / 0.92;
    let run = if k == 2 { step(1.9, 4.2, pace) } else { step(1.9, 3.7, pace) };
    let duty = mix(0.63, 0.37, run) - 0.02 * (pace - 4.0).max(0.0);
    // Più il ritmo è lento, più la falcata è lunga: il piede resta fermo a terra. Oltre 1,1 gambe d'appoggio non ci arriverebbe.
    let cycle = leg * ((0.70 + 0.44 * pace.min(7.0)) / cfg.tempo).min(1.1 / duty);
    foe.stride = (foe.stride + walked / (cycle * l.size)).fract();

    // ---- Posa ----
    let (want, rate) = target(foe, l, run, cfg);
    foe.pose = blend(&foe.pose, &want, if fresh { 1.0 } else { (rate * dt).min(1.0) });
    let mut q = foe.pose;
    let gait = q[GAIT][0].clamp(0.0, 1.0) * (pace / 0.7).min(1.0);
    let phase = foe.stride * std::f32::consts::TAU;
    let (beat, lean) = (phase.cos(), (phase - duty * std::f32::consts::PI).cos());
    let [arm_s, arm_d, twist, bob]: [f32; 4] = std::array::from_fn(|i| mix(SWAY[k][0][i], SWAY[k][1][i], run) * gait);
    let reach = cycle * duty * 0.5;
    // Al passo il corpo è più alto a metà appoggio, di corsa è più alto in volo.
    let rise = (2.0 * phase - duty * std::f32::consts::TAU).cos();
    q[HIP][0] -= 0.018 * lean * gait * (1.0 - run * 0.6);
    q[HIP][1] += bob * rise * mix(1.0, -1.0, step(0.25, 0.6, run)) - gait * (0.046 * (reach / leg / 0.42).powi(2) * (1.0 - run) + 0.022 * run);
    q[PELVIS][1] -= 0.55 * twist * beat;
    q[PELVIS][2] -= 0.030 * lean * gait;
    q[CHEST][1] += 1.35 * twist * beat;
    q[CHEST][2] += 0.022 * lean * gait;
    q[HAND_S][2] += arm_s * beat;
    q[HAND_D][2] -= arm_d * beat;
    q[HAND_S][1] -= arm_s * 0.40 * beat;
    q[HAND_D][1] += arm_d * 0.40 * beat;
    if k == 0 {
        // Il gelo lo tiene rigido: ogni tanto qualcosa cede e la testa scatta.
        let crack = (foe.since * 0.55 + l.seed * 7.0).fract();
        let snap = step(0.0, 0.03, crack) * (1.0 - step(0.10, 0.30, crack));
        q[HEAD][1] += if l.seed > 0.5 { 0.30 } else { -0.30 } * snap;
        q[HEAD][2] += 0.10 * snap;
        q[CHEST][1] -= 0.10 * snap;
    }
    if k == 1 {
        q[HEAD][2] += 0.05 * (foe.since * 5.0 + l.seed * 9.0).sin(); // la Folata non sta mai ferma
    }

    // ---- Colpi subiti ----
    if l.hp < foe.hp - 1e-4 {
        foe.hurt = (foe.hurt.max(0.0) + 0.45 + 2.0 * (foe.hp - l.hp)).min(1.0);
        foe.side = if (l.hp * 997.0).fract() > 0.5 { 1.0 } else { -1.0 };
    }
    foe.hp = l.hp;
    foe.hurt *= 1.0 - (dt * 7.0).min(1.0);
    let shock = foe.hurt * [1.0, 1.0, 0.35][k];
    q[CHEST][0] += 0.20 * shock;
    q[CHEST][1] += 0.30 * foe.side * shock;
    q[HEAD][0] += 0.16 * shock;
    q[HEAD][2] += 0.16 * foe.side * shock;

    // ---- Tronco e testa ----
    let root = Root { s, c, size: l.size, at: l.at };
    let hips = euler(q[PELVIS]);
    let hip = add(p[0], q[HIP], leg);
    let trunk = both(&hips, &euler(q[CHEST]));
    let chest = add(hip, turn(&hips, sub(p[1], p[0])), 1.0);
    let head = euler(q[HEAD]);
    let neck = add(chest, turn(&trunk, sub(p[2], p[1])), 1.0);
    out[0] = root.bone(&hips, hip, p[0], 1.0);
    out[1] = root.bone(&trunk, chest, p[1], 1.0);
    out[2] = root.bone(&head, neck, p[2], 1.0);
    out[3] = root.bone(&both(&head, &euler([-q[MISC][0], 0.0, 0.0])), add(neck, turn(&head, sub(p[3], p[2])), 1.0), p[3], 1.0);

    // ---- Braccia: prima la destra, perché la sinistra può reggere l'asta ----
    let blade = norm(q[BLADE]);
    let mut fist = [0.0; 3];
    for (o, out_x, hand) in [(ARM_D, 1.0, q[HAND_D]), (ARM_S, -1.0, q[HAND_S])] {
        let rest = [p[o], p[o + 1], p[o + 2]];
        let arm = len(sub(rest[1], rest[0])) + len(sub(rest[2], rest[1]));
        let shoulder = add(chest, turn(&trunk, sub(p[o], p[1])), 1.0);
        let mut goal = add(shoulder, turn(&trunk, [hand[0] * out_x, hand[1], hand[2]]), arm);
        // Il gomito sta in basso e verso fuori; con la mano alta passa davanti.
        let (back, pole) = ([0.0, 0.0, 1.0], turn(&trunk, [0.45 * out_x, -0.55, mix(0.65, -0.35, step(0.0, 0.8, hand[1]))]));
        let mut axis = blade;
        if o == ARM_S {
            let (grip, own) = (q[MISC][2].clamp(0.0, 1.0), [-q[PALM][0], q[PALM][1], q[PALM][2]]);
            if grip > 0.0 {
                // Il pugno sinistro sta sull'asta, davanti al destro: il polso si ricava da come arriva l'avambraccio.
                let hold = add(fist, blade, dot(sub(goal, fist), blade).clamp(0.20, 0.78));
                let try_out = limb(shoulder, hold, rest, back, pole);
                let g = sub(p[WEAPON], p[ARM_D + 2]);
                let off = turn(&align(FORWARD, DOWN, blade, norm(sub(try_out.end, try_out.joint))), [-g[0], g[1], g[2]]);
                goal = add(goal, sub(sub(hold, off), goal), grip);
            }
            axis = norm(add(own, sub(blade, own), grip));
        }
        let a = limb(shoulder, goal, rest, back, pole);
        let down = norm(sub(a.end, a.joint));
        let palm = align(FORWARD, DOWN, axis, down);
        // L'avambraccio prende metà del giro del polso, come fanno radio e ulna.
        let rest_dir = norm(sub(rest[2], rest[1]));
        let (elbow, wrist) = (turn(&a.lower, back), flat(turn(&palm, back), down));
        let fore = align(rest_dir, back, down, add(flat(elbow, down), wrist, 0.8));
        out[o] = root.bone(&a.upper, shoulder, p[o], 1.0);
        out[o + 1] = root.bone(&fore, a.joint, p[o + 1], 1.0);
        out[o + 2] = root.bone(&palm, a.end, p[o + 2], 1.0);
        if o == ARM_D {
            fist = add(a.end, turn(&palm, sub(p[WEAPON], p[o + 2])), 1.0);
            out[WEAPON] = root.bone(&palm, fist, p[WEAPON], q[MISC][1].clamp(0.0, 1.0));
        }
    }

    // ---- Gambe ----
    let mut swing = [0.0; 2];
    for (i, side) in [-1.0, 1.0].into_iter().enumerate() {
        let (o, stand) = (LEGS + i * 3, q[FOOT_S + i]);
        let f = footfall((foe.stride + 0.5 * i as f32).fract(), duty, reach / leg, run);
        let ahead = (f[0] - 0.10 * run) * leg;
        let mut ankle = p[o + 2];
        ankle[0] += mix(stand[0] * side, foe.dir[0] * ahead - 0.03 * side * run, gait);
        ankle[1] += mix(stand[1], f[1] * leg, gait);
        ankle[2] += mix(stand[2], foe.dir[1] * ahead, gait);
        let joint = add(hip, turn(&hips, sub(p[o], p[0])), 1.0);
        let a = limb(joint, ankle, [p[o], p[o + 1], p[o + 2]], FORWARD, turn(&hips, [0.16 * side, 0.12, -1.0]));
        let thigh = sub(a.joint, joint);
        swing[i] = (-dot(thigh, hips[2])).atan2(-dot(thigh, hips[1]));
        // Un piede sollevato segue la gamba; a terra resta piatto.
        let tip = mix(stand[1].clamp(0.0, 0.5) * 0.9, f[2], gait);
        out[o] = root.bone(&a.upper, joint, p[o], 1.0);
        out[o + 1] = root.bone(&a.lower, a.joint, p[o + 1], 1.0);
        out[o + 2] = root.bone(&euler([-tip, -0.10 * side, 0.0]), a.end, p[o + 2], 1.0);
    }

    // ---- Sciarpa e falde: in ritardo sul corpo ----
    let slip = [foe.dir[1] * pace, foe.dir[0] * pace];
    let calm = [0.045 * slip[0] - 0.7 * q[HEAD][0] + 0.10 * bob * 10.0 * rise, 0.05 * slip[1]];
    let h = dt.min(0.034);
    for i in 0..2 {
        foe.scarf[i + 2] += ((calm[i] - foe.scarf[i]) * 90.0 - foe.scarf[i + 2] * 9.0) * h;
        foe.scarf[i] = (foe.scarf[i] + foe.scarf[i + 2] * h).clamp(-0.9, 0.5);
    }
    let flow = both(&head, &euler([foe.scarf[0], 0.0, foe.scarf[1]]));
    out[SCARF] = root.bone(&flow, add(neck, turn(&head, sub(p[SCARF], p[2])), 1.0), p[SCARF], 1.0);
    let drift = 0.35 * foe.scarf[0] - 0.02;
    let flaps = [swing[0].max(0.0) * 0.72 + drift.max(-0.06), swing[1].max(0.0) * 0.72 + drift.max(-0.06), swing[0].min(swing[1]).min(0.0) * 0.75 + drift];
    for (i, f) in flaps.into_iter().enumerate() {
        let at = p[FLAPS + i];
        out[FLAPS + i] = root.bone(&both(&hips, &euler([f, 0.0, 0.4 * foe.scarf[1]])), add(hip, turn(&hips, sub(at, p[0])), 1.0), at, 1.0);
    }
    foe.at = l.at;
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::test_world;

    /// Un nemico solo, mosso a mano a 60 fotogrammi al secondo verso -Z.
    fn stage(kind: u32, generation: u32) -> Box<World> {
        let mut w = test_world();
        (w.view.kind[0], w.view.generation[0], w.view.hp[0]) = (kind, generation, 1.0);
        (w.view.x[0], w.view.z[0]) = (50.0, 50.0);
        w
    }
    fn frame(w: &mut World, state: u32, speed: f32) {
        w.view.state[0] = state;
        w.view.z[0] -= speed / 60.0;
        anim::animate(w, 1.0 / 60.0, 0.0, 1.6, 0.0);
    }
    /// Dove finisce un punto del modello a riposo attaccato a un osso.
    fn point(w: &World, bone: usize, p: V3) -> V3 {
        let m = &w.anim.bone_mats[bone];
        [0, 4, 8].map(|r| m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3])
    }

    #[test]
    fn planted_feet_do_not_slide() {
        for kind in 0..3 {
            for speed in [1.3, 2.2, 3.0, 4.6, 5.6] {
                let mut w = stage(kind, 1);
                (0..120).for_each(|_| frame(&mut w, st::CHASE, speed));
                let (mut slip, mut held) = (0.0, 0);
                let (mut last, k): ([Option<V3>; 2], f32) = ([None; 2], PIVOTS[kind as usize][LEGS][1] / 0.92);
                for _ in 0..180 {
                    frame(&mut w, st::CHASE, speed);
                    for (i, before) in last.iter_mut().enumerate() {
                        let a = PIVOTS[kind as usize][LEGS + 2 + i * 3];
                        let ball = point(&w, LEGS + 2 + i * 3, [a[0], a[1] - FOOT[1] * k, a[2] - FOOT[0] * k]);
                        let now = (ball[1] < 0.012).then_some(ball);
                        if let (Some(a), Some(b)) = (*before, now) {
                            slip += (a[0] - b[0]).hypot(a[2] - b[2]);
                            held += 1;
                        }
                        *before = now;
                    }
                }
                let share = slip * 60.0 / held.max(1) as f32 / speed;
                println!("tipo {kind} a {speed} m/s: scivola del {:.1}%, appoggiato {:.0}%", share * 100.0, held as f32 / 3.6);
                assert!(share < 0.08 && held > 50, "tipo {kind} a {speed} m/s: i piedi scivolano");
            }
        }
    }

    #[test]
    fn a_shot_at_the_visible_head_is_a_headshot() {
        let cases = [
            (st::CHASE, 0.0, 60), (st::CHASE, 1.3, 60), (st::CHASE, 3.0, 60), (st::CHASE, 4.6, 60), (st::CHASE, 5.6, 60),
            (st::WINDUP, 0.0, 24), (st::RECOVER, 0.0, 40), (st::TEAR, 0.0, 90), (st::CHANT, 0.0, 108), (st::LUNGE, 9.4, 19),
        ];
        let mut bad = 0;
        for kind in 0..3 {
            for (state, speed, frames) in cases {
                if (state == st::CHANT && kind != 2) || (state == st::LUNGE && kind != 1) {
                    continue;
                }
                let (mut worst, mut missed) = ([0.0f32; 3], 0);
                for generation in 1..6 {
                    let mut w = stage(kind, generation);
                    (0..60).for_each(|_| frame(&mut w, if state == st::RECOVER { st::WINDUP } else { st::CHASE }, if state == st::CHASE { speed } else { 0.0 }));
                    for _ in 0..frames {
                        frame(&mut w, state, speed);
                        let e = EYES[kind as usize];
                        let c = point(&w, 2, [0.0, e[1] + 0.02, e[2] + 0.07]);
                        // Da davanti e di fianco, alla quota della testa che si vede.
                        for d in [[0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [-0.7071, 0.0, 0.7071]] {
                            missed += !matches!(ray::enemy(&w.view, 0, add(c, d, -4.0), d), Some((_, true))) as u32;
                        }
                        let (y, fwd) = match kind { 1 => (1.42, 0.26), 2 => (1.90, 0.05), _ => (1.62, 0.15) };
                        let off = [c[1] - y, w.view.z[0] - c[2] - fwd];
                        if off[0].hypot(off[1]) > worst[0] {
                            worst = [off[0].hypot(off[1]), off[0], off[1]];
                        }
                    }
                }
                println!("tipo {kind} stato {state} a {speed} m/s: testa a {:.0} cm dal bersaglio (su {:.0}, avanti {:.0}), mancati {missed}", worst[0] * 100.0, worst[1] * 100.0, worst[2] * 100.0);
                bad += missed;
            }
        }
        assert_eq!(bad, 0, "la testa visibile esce dal bersaglio");
    }
}
