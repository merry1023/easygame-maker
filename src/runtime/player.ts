import { createScenarioPlayer } from "./scenario";
import { kindOf } from "../core/objectkinds";
import { initialValues, type Variable } from "../core/variables";
import { loadFonts } from "../core/fonts";
import { showLoading } from "./loading";
import { createObject, createKindObject, nextCameraNo, SHAPES, type Shape } from "../core/scene";
// サンドボックスiframe内で動くゲーム本体(書き出しでも使う予定)
import { createInput } from "./input";
import * as THREE from "three";
import type { ProjectFile } from "../core/files";
import type { SceneObject } from "../core/scene";
import { applyObject, createMesh, createSounds, disposeMesh, releaseModels, setModelLods, updateLod } from "./shapes";
import type { AudioInfo } from "./audio";
import { createLodControl, lodSettings, type LodSettings, type MeshLod } from "../core/lod";
import { createInstancingControl, createQualityControl, instancingSettings, qualitySettings, type InstancingSettings, type QualitySettings } from "../core/perf";
import { createInstancing } from "./instancing";
import { createStruct } from "../core/struct";
import { RICKROLL_URL } from "../core/recommended";
import { createFlowLog } from "./flowlog";
import { createGameApi } from "./api";
import { createTemplates } from "./templates";

import { createGameUi } from "./ui";
import { createPhysics } from "./physics";
import { instantiate, nextObjroidNo, type Objroid } from "../core/objroid";
import type { Engine } from "../core/physics";
import type { Backend } from "../physics/types";

export interface GameData {
  objroids?: Objroid[];
  physics?: Engine;
  objects: SceneObject[];
  files: ProjectFile[];
  levelScripts: string[];
  variables?: Variable[];
  levels?: { variables?: Variable[]; id: string; name: string; objects: SceneObject[]; scripts?: string[]; ui?: string[] }[];
  levelId?: string;
  lastOrder?: number;
  lod?: { settings: LodSettings; models: Record<string, MeshLod[]> };
  globalScripts: string[];
  instancing?: InstancingSettings;
  quality?: QualitySettings;
  audioInfo?: Record<string, AudioInfo>;
  screen: { width: number; height: number };
  ui: string[]; // 開始するレベルで表示するUIファイル
  globalUi?: string[];
}

interface Script { start?: Function; update?: Function; command?: Function; block?: () => string }
interface Instance extends Script { api?: object; id: string; name: string; obj: THREE.Mesh | null }
export interface ErrorPlace { file: string; line?: number; block?: string }

// 空の値(nullやundefined)を使おうとしたエラーは「ぬるぽ」と表示する
const NULL_ERROR = /(TypeError: .*(Cannot (read|set) propert\w+ (\S+ )?of (null|undefined)|(null|undefined) is not an object|is (null|undefined)|can't access property).*|Error: 対象のオブジェクトがありません.*)/;
const send = (type: string, text = "", place?: ErrorPlace) =>
  parent.postMessage({ egm: type, text: type === "error" ? text.replace(NULL_ERROR, "ぬるぽ($1)") : text, place }, "*");

// 再生は別ウィンドウなので、postMessageの送信元は再生ウィンドウ(parent)ではなく、それを開いた編集画面になる
const fromEditor = (e: MessageEvent) => !!e.source && (e.source === parent || e.source === parent.opener);

// new Functionは先頭に2行足すので、その分を引く
function lineOf(e: unknown) {
  const found = (e as Error)?.stack?.match(/(?:<anonymous>|> Function):(\d+):\d+/);
  return found ? Math.max(1, Number(found[1]) - 2) : undefined;
}

type Point = THREE.Object3D | { x: number; y: number; z: number };
const worldOf = (p: Point) => {
  if (!p) throw new Error("対象のオブジェクトがありません");
  return p instanceof THREE.Object3D ? p.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(p.x, p.y, p.z);
};

let hideLoading = async () => {};

/** ログ用の表示。オブジェクトは名前、ベクトルなどは中身を出す */
function readable(v: unknown): string {
  if (v instanceof THREE.Object3D) return v.name;
  if (Array.isArray(v)) return v.map(readable).join(", ");
  if (v && Object.getPrototypeOf(v) === Object.prototype) {
    return `{${Object.entries(v).map(([k, x]) => `${k}: ${typeof x === "number" ? Math.round(x * 100) / 100 : readable(x)}`).join(", ")}}`;
  }
  return String(v);
}

// 再生タブに依頼して、返事を待つ
const waiting = new Map<number, (ok: boolean) => void>();
let asked = 0;
const ask = (type: string, text: unknown) => new Promise<boolean>((resolve) => {
  waiting.set(++asked, resolve);
  parent.postMessage({ egm: type, text: String(text), id: asked }, "*");
});
addEventListener("message", (e) => {
  if (e.source !== parent || typeof e.data?.egmReply !== "number") return;
  waiting.get(e.data.egmReply)?.(!!e.data.ok);
  waiting.delete(e.data.egmReply);
});

async function run(data: GameData) {
  const counters = new Map<string, number>();
  await loadFonts(JSON.stringify([data.objects, data.levels, data.objroids, data.files.map((f) => f.code)])); // 文字を描く前にそろえる
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  document.body.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2b313c);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(3, 6, 4);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x333844, 1.5), sun);
  // レベルにカメラがあれば番号が一番小さいものを使い、なければ固定の視点
  const view = data.objects.filter((o) => o.camera).sort((a, b) => a.camera!.no - b.camera!.no)[0];
  let active = view;
  const perspective = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = perspective;
  // 使用中のカメラの設定を映像に反映する
  const useLens = () => {
    const lens = active?.camera;
    camera = lens?.ortho ? flat : perspective;
    const aspect = innerWidth / innerHeight;
    const half = (lens?.size ?? 10) / 2;
    Object.assign(flat, { left: -half * aspect, right: half * aspect, top: half, bottom: -half });
    perspective.fov = lens?.fov ?? 60;
    perspective.aspect = aspect;
    camera.updateProjectionMatrix();
  };
  for (const c of [perspective, flat]) {
    c.position.set(0, 5, 8);
    c.lookAt(0, 0, 0);
  }
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight);
    useLens();
  };
  addEventListener("resize", resize);
  resize();

  const input = createInput(renderer.domElement);
  addEventListener("contextmenu", (e) => e.preventDefault());

  const byMaster = (id: string) => meshes[data.objects.findIndex((o) => o.id === id)];
  setModelLods(data.lod?.models); // 最初のモデルを読み込む前に渡す
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = data.objects.map((o) => {
    const mesh = createMesh();
    applyObject(mesh, o, data.files);
    mesh.name = o.name;
    scene.add(mesh);
    return mesh;
  });
  data.objects.forEach((o, i) => { if (o.master) byMaster(o.master)?.add(meshes[i]); });
  const sounds = createSounds();
  sounds.sync(data.objects, data.files);
  const byId = new Map(data.objects.map((o, i) => [o.id, meshes[i]]));
  const vars = initialValues(data.variables);
  const lod = createLodControl(lodSettings(data.lod?.settings)); // レベルを移動しても残る
  const instancing = createInstancingControl(instancingSettings(data.instancing));
  const quality = createQualityControl(qualitySettings(data.quality));
  const api = createGameApi(data.files, data.audioInfo, () => [...byId.values()], sounds);
  const started = new Set<string>(); // 再生を始めたメッセージエリア
  const ui = createGameUi({ files: data.files, screen: data.screen, attached: [...(data.globalUi ?? []), ...data.ui] }, vars,
    {
      restart: () => send("restart"), error: (text) => send("error", text), key: (code, down) => input.virtual(code, down),
      volume: (target, percent) => {
        const t = target as Parameters<typeof api.audio.getVolume>[0];
        if (percent !== undefined) api.audio.volume(t, percent);
        return api.audio.getVolume(t);
      },
    }, { lod, instancing, quality });
  const sources = new Map<THREE.Object3D, SceneObject>();
  const factory = (window as { egmPhysics?: () => Promise<Backend> }).egmPhysics;
  if (data.physics && data.physics !== "none" && !factory) send("error", "物理エンジンを読み込めませんでした");
  const physics = createPhysics(await factory?.(), sources, (text) => send("error", text));
  // インスペクタの項目をスクリプトから読み書きできるようにする
  const register = (o: SceneObject, mesh: (typeof meshes)[number]) => {
    sources.set(mesh, o);
    const prop = <T>(key: string, get: () => T, set: (v: T) => void) => Object.defineProperty(mesh, key, { get, set });
    Object.defineProperty(mesh, "master", { get: () => (mesh.parent?.userData.isObject ? mesh.parent : null) });
    Object.defineProperty(mesh, "maid", { get: () => mesh.children.filter((c) => c.userData.isObject) });
    mesh.userData.object = o;
    api.bind(mesh);
    if (o.type === "sound") {
      const resync = () => sounds.sync(data.objects, data.files);
      prop("muted", () => !!o.muted, (v: boolean) => { o.muted = !!v; resync(); });
      prop("falloff", () => !!o.falloff, (v: boolean) => { o.falloff = !!v; resync(); });
    }
    const lens = o.camera;
    if (lens) {
      const number = (v: unknown, min: number, max: number, old: number) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : old);
      prop("cameraNo", () => lens.no, () => {});
      prop("fov", () => lens.fov, (v: number) => { lens.fov = number(v, 1, 179, lens.fov); });
      prop("size", () => lens.size, (v: number) => { lens.size = number(v, 0.1, 1000, lens.size); });
      prop("ortho", () => lens.ortho, (v: boolean) => { lens.ortho = !!v; });
    }
  };
  data.objects.forEach((o, i) => register(o, meshes[i]));
  const ray = new THREE.Raycaster();
  const templates = createTemplates({
    sources,
    clone: (obj) => game.clone(obj as THREE.Mesh),
    destroy: (obj) => destroy(obj),
    count: (name, n) => void game.counter.add(name, n),
    pressed: (code) => input.isPressed(code),
    clicked: (obj) => {
      if (!input.isPressed("Mouse0")) return false;
      ray.setFromCamera(new THREE.Vector2(input.mouse.nx, input.mouse.ny), camera);
      return ray.intersectObject(obj, true).length > 0;
    },
    error: (text) => send("error", text),
    scene,
    image: (name) => data.files.find((f) => f.name === name && f.data?.startsWith("data:image/"))?.data,
  });

  // 再生中の生成と削除。増えすぎて固まらないように上限を付ける
  const LIMIT = data.lastOrder ?? 20001; // 打ち止め
  let born: (typeof meshes)[number][] = []; // 次のフレームでスクリプトを始める
  const add = (o: SceneObject, parent: THREE.Object3D, placed = false) => {
    if (!placed && data.objects.length >= LIMIT) throw new Error(`打ち止め(ラストオーダー): オブジェクトは${LIMIT}個までです`);
    const mesh = createMesh() as (typeof meshes)[number];
    applyObject(mesh, o, data.files);
    mesh.name = o.name;
    parent.add(mesh);
    data.objects.push(o);
    byId.set(o.id, mesh);
    register(o, mesh);
    born.push(mesh);
    return mesh;
  };
  const sourceOf = (obj: THREE.Object3D) => {
    const o = sources.get(obj);
    if (!o) throw new Error("対象のオブジェクトがありません");
    return o;
  };
  /** maidも一緒に複製する */
  const clone = (obj: THREE.Object3D, parent: THREE.Object3D): THREE.Object3D => {
    const source = sourceOf(obj);
    const maids = obj.children.filter((c) => sources.has(c));
    const camera = source.camera && { ...source.camera, no: nextCameraNo(data.objects) };
    const mesh = add({ ...source, id: crypto.randomUUID(), name: obj.name, camera }, parent);
    mesh.position.copy(obj.position);
    mesh.quaternion.copy(obj.quaternion);
    mesh.scale.copy(obj.scale);
    mesh.visible = obj.visible;
    if (obj.userData.recolored) (mesh as unknown as { color: string }).color = source.color;
    maids.forEach((maid) => clone(maid, mesh));
    return mesh;
  };
  const destroy = (obj: THREE.Object3D) => {
    if (!sources.has(obj)) return; // 削除済みなら何もしない
    obj.children.filter((c) => sources.has(c)).forEach(destroy);
    const o = sources.get(obj)!;
    sources.delete(obj);
    obj.removeFromParent();
    byId.delete(o.id);
    data.objects.splice(data.objects.indexOf(o), 1);
    disposeMesh(obj as THREE.Mesh); // 動画もここで止まる
    born = born.filter((m) => m !== obj);
    instances = instances.filter((s) => {
      if (s.obj !== obj) return true;
      s.start = s.update = undefined;
      return false;
    });
    if (active === o) active = data.objects.filter((x) => x.camera).sort((a, b) => a.camera!.no - b.camera!.no)[0];
    if (o.type === "sound") sounds.sync(data.objects, data.files);
  };
  const spawned = new Map<string, number>(); // レベルと分類ごとの、最後に使った号
  let elapsed = 0;
  const levels = structuredClone(data.levels ?? []); // 読み込み直せるように、最初の状態を残す
  let levelId = data.levelId;
  let next: (typeof levels)[number] | undefined;
  let timers: { at: number; resolve(): void }[] = [];
  // 条件を待っているもの。毎フレーム調べる
  interface Watch { check(): unknown; until: boolean; resolve(): void; reject(e: unknown): void; busy?: boolean }
  let watches: Watch[] = [];
  const watch = (check: () => unknown, until: boolean) => new Promise<void>((resolve, reject) => watches.push({ check, until, resolve, reject }));
  const runWatches = () => {
    for (const w of [...watches]) {
      if (w.busy) continue;
      const done = (value: unknown) => {
        w.busy = false;
        if (!!value !== w.until) return;
        watches = watches.filter((x) => x !== w);
        w.resolve();
      };
      const fail = (e: unknown) => { watches = watches.filter((x) => x !== w); w.reject(e); };
      try {
        const value = w.check();
        if (value instanceof Promise) { w.busy = true; value.then(done, fail); } else done(value);
      } catch (e) { fail(e); }
    }
  };
  // 名前付きのストップウォッチと、あとで実行する予約。どちらもゲーム内の時間で進む
  const clocks = new Map<string, { from: number; total: number; running: boolean }>();
  const clockTime = (name: unknown) => {
    const c = clocks.get(String(name));
    return c ? c.total + (c.running ? elapsed - c.from : 0) : 0;
  };
  let jobs: { at: number; every?: number; name: string; run(): unknown }[] = [];
  const schedule = (seconds: unknown, run: () => unknown, repeat: boolean, name: unknown = "") => {
    const wait = Math.max(0, Number(seconds) || 0), key = String(name);
    // 同じ名前の繰り返しは置き換える(毎フレーム呼んでも増えないように)
    if (repeat && key) jobs = jobs.filter((j) => !(j.every !== undefined && j.name === key));
    jobs.push({ at: elapsed + wait, every: repeat ? wait : undefined, name: key, run });
  };
  const runJobs = () => {
    for (const job of jobs.filter((j) => j.at <= elapsed)) {
      if (!jobs.includes(job)) continue; // 先の予約の中で止められた
      if (job.every === undefined) jobs = jobs.filter((j) => j !== job);
      else job.at = elapsed + job.every;
      const fail = (e: unknown) => { jobs = jobs.filter((j) => j !== job); send("error", `タイマー${job.name && `「${job.name}」`}: ${e}`); };
      try {
        const result = job.run();
        if (result instanceof Promise) result.catch(fail);
      } catch (e) { fail(e); }
    }
  };
  const timer = {
    start(name: unknown) { clocks.set(String(name), { from: elapsed, total: 0, running: true }); },
    /** 同じ名前の繰り返しと予約も止める */
    stop(name: unknown) {
      const c = clocks.get(String(name));
      if (c?.running) clocks.set(String(name), { from: elapsed, total: clockTime(name), running: false });
      jobs = jobs.filter((j) => j.name !== String(name));
    },
    resume(name: unknown) {
      const c = clocks.get(String(name));
      if (!c) this.start(name);
      else if (!c.running) clocks.set(String(name), { ...c, from: elapsed, running: true });
    },
    reset(name: unknown) { clocks.delete(String(name)); },
    time: clockTime,
  };
  // 指令。送った分は、次の処理でまとめて届ける(受けた側がまた送っても止まらないように)
  let mail: { name: string; target: unknown }[] = [];
  const command = {
    /** targetは、省略で全員。オブジェクトか、オブジェクト名を指定できる */
    send(name: unknown, target?: unknown) { mail.push({ name: String(name), target }); },
  };
  const game = {
    command,
    /** ゲーム内の時間で待つ。0秒なら次のフレームまで */
    wait: (seconds: number) => new Promise<void>((resolve) => timers.push({ at: elapsed + Math.max(0, Number(seconds) || 0), resolve })),
    waitUntil: (check: () => unknown) => watch(check, true),
    waitWhile: (check: () => unknown) => watch(check, false),
    timer,
    after: (seconds: number, run: () => unknown, name?: string) => schedule(seconds, run, false, name),
    every: (seconds: number, run: () => unknown, name?: string) => schedule(seconds, run, true, name),
    audio: api.audio,
    media: api.media,
    struct: (name: string) => createStruct(data.files, String(name)),
    input,
    screen: {
      get width() { return innerWidth; },
      get height() { return innerHeight; },
      get isFullscreen() { return !!document.fullscreenElement; },
      /** ブラウザはキーやクリックの直後しか許可しない。成否を返す */
      fullscreen: () => document.documentElement.requestFullscreen().then(() => true, () => false),
    },
    // 3Dモデル内の部品は対象にしない
    find(name: string) {
      let hit: THREE.Object3D | undefined;
      scene.traverse((o) => { if (!hit && o.userData.isObject && o.name === name) hit = o; });
      return hit;
    },
    /** レベルの切り替えは、次のフレームの最初に行う。ゲーム変数とBGMは引き継ぐ */
    loadLevel(name: string) {
      const found = levels.find((l) => l.name === name);
      if (!found) throw new Error(`レベル「${name}」がありません`);
      next = found;
    },
    reloadLevel() { next = levels.find((l) => l.id === levelId); },
    nextLevel() {
      const found = levels[levels.findIndex((l) => l.id === levelId) + 1];
      if (!found) throw new Error("次のレベルがありません");
      next = found;
    },
    /** 複製する。付いているスクリプトも次のフレームから動く */
    clone(obj: THREE.Object3D) {
      sourceOf(obj);
      const copy = clone(obj, obj.parent ?? scene);
      sounds.sync(data.objects, data.files);
      return copy;
    },
    /** 人造物体を生成し、rootを返す。付いているスクリプトは次のフレームから動く */
    spawn(name: string, x = 0, y = 0, z = 0) {
      const template = data.objroids?.find((t) => t.name === String(name));
      if (!template) throw new Error(`人造物体「${name}」はありません`);
      // 消した番号は使い回さない
      const key = `${levelId} ${template.kind}`;
      const no = Math.max(nextObjroidNo(data.objects, template.kind), (spawned.get(key) ?? 0) + 1);
      if (data.objects.length + template.objects.length > LIMIT) throw new Error(`打ち止め(ラストオーダー): オブジェクトは${LIMIT}個までです`);
      spawned.set(key, no);
      const made = instantiate(template, no, [Number(x), Number(y), Number(z)]);
      let root: THREE.Object3D | undefined;
      // rootから順に作る。maidはmasterができてから付ける
      const pending = [...made];
      while (pending.length) {
        const at = pending.findIndex((o) => !o.master || byId.has(o.master));
        const [o] = pending.splice(Math.max(0, at), 1);
        if (o.camera) o.camera.no = nextCameraNo(data.objects);
        const mesh = add(o, (o.master && byId.get(o.master)) || scene);
        root ??= mesh;
      }
      sounds.sync(data.objects, data.files);
      return root!;
    },
    /** 基本図形を作る */
    create(shape: Shape | (string & {}), x = 0, y = 0, z = 0) {
      const made = kindOf(shape) ? createKindObject(shape)
        : Object.hasOwn(SHAPES, shape) ? createObject(shape as Shape) : undefined;
      if (!made) throw new Error(`図形「${shape}」はありません`);
      return add({ ...made, position: [Number(x), Number(y), Number(z)] }, scene);
    },
    destroy(obj: THREE.Object3D) {
      if (!obj) throw new Error("対象のオブジェクトがありません");
      destroy(obj);
    },
    /** 2つの間の距離。オブジェクトでもベクトルでも指定できる */
    distance: (a: Point, b: Point) => worldOf(a).distanceTo(worldOf(b)),
    /** 対象の方を向く。カメラは写す方向を対象へ向ける */
    lookAt(obj: THREE.Object3D, target: Point) {
      obj.lookAt(worldOf(target));
      if ("cameraNo" in obj) obj.rotateY(Math.PI); // カメラは-Zが前
    },
    log: (...args: unknown[]) => send("log", args.map(readable).join(" ")),
    // エンジン開発者のおすすめ(実際の処理は再生ウィンドウ側)
    rickroll: (url: unknown = RICKROLL_URL) => send("rickroll", String(url)),
    trial: () => send("trial"),
    abeHiroshi: () => send("abe"),
    scenario: createScenarioPlayer(data.files, data.screen, [...(data.globalUi ?? []), ...data.ui], vars, (): any => game),
    /** テンプレートの出来事と設定: on・get・set・open・close・damage */
    get template() { return templates.api; },
    /** 名前ごとのカウンター。レベルを移動しても残る */
    counter: {
      get: (name: unknown) => counters.get(String(name)) ?? 0,
      set: (name: unknown, value: unknown) => void counters.set(String(name), Number(value) || 0),
      add: (name: unknown, n: unknown = 1) => {
        const next = (counters.get(String(name)) ?? 0) + (Number(n) || 0);
        counters.set(String(name), next);
        return next;
      },
      reset: (name: unknown) => void counters.delete(String(name)),
    },
    alert: (text: unknown) => ask("alert", text),
    notify: (text: unknown) => ask("notify", text),
    openUrl: (url: unknown) => send("openUrl", String(url)),
    /** "notification"・"popup"・"fullscreen"の許可を求める。成否を返す */
    requestPermission: (kind: unknown) => ask("permission", kind),
    physics: physics.api,
    flowLog: createFlowLog((text) => send("log", `(米) ${text}`)),
    /** 遠くの3Dモデルを軽くする設定: enabled・near・far */
    lod,
    /** 同じ見た目をまとめて描く設定: enabled・min */
    instancing,
    /** 画質: auto・level(0が最高、3が低) */
    quality,
    vars,
    /** このレベルだけの変数。レベルを読み込むと初期値に戻る */
    local: initialValues(data.levels?.find((l) => l.id === data.levelId)?.variables),
    ui: ui.api,
    camera: {
      /** 番号か名前でカメラを切り替える */
      use(target: number | string) {
        const found = data.objects.find((o) => o.camera && (typeof target === "number" ? o.camera.no === target : byId.get(o.id)!.name === target));
        if (!found) throw new Error(`カメラ「${target}」がありません`);
        active = found;
      },
      /** 使用中のカメラのオブジェクト */
      get current() { return active && byId.get(active.id); },
    },
  };

  let instances: Instance[] = [];
  // 同じスクリプトを何個に付けても、読み込み(構文の解析)は1回だけにする。変数は呼ぶたびに別々になる
  const factories = new Map<string, () => unknown>();
  const load = (ids: string[], obj: THREE.Mesh | null) => {
    for (const id of ids) {
      const file = data.files.find((f) => f.id === id && f.kind === "js");
      if (!file) continue;
      try {
        let factory = factories.get(id);
        if (!factory) {
          factory = new Function(`${file.code ?? ""}
;return { start: typeof start === "function" ? start : undefined, update: typeof update === "function" ? update : undefined, command: typeof command === "function" ? command : undefined, block: () => typeof egmBlock === "string" ? egmBlock : "" };`) as () => unknown;
          factories.set(id, factory);
        }
        instances.push({ ...(factory() as Script), id: file.id, name: file.name, obj });
      } catch (e) {
        send("error", `${file.name}: ${e}`, { file: file.id });
      }
    }
  };
  load(data.globalScripts, null);
  // ゲーム全体のスクリプトは、レベルを切り替えても動き続ける
  const globals = new Set(instances);
  // レベル側の「秒待つ」は、切り替えた後は再開しない
  let generation = 0;
  const levelApi = () => {
    const born = generation;
    const api = Object.create(game) as typeof game;
    // レベル側で登録したUIのイベントは、切り替えると消す
    api.ui = { ...ui.api, onClick: (ref, fn) => ui.api.onClick(ref, fn, true), onInput: (ref, fn) => ui.api.onInput(ref, fn, true) };
    const here = <T>(done: Promise<T>) => done.then((v) => (born === generation ? v : new Promise<T>(() => {})));
    api.wait = (seconds: number) => here(game.wait(seconds));
    // 切り替えた後は、条件も調べず、予約も実行しない
    api.waitUntil = (check) => here(game.waitUntil(() => born === generation && check()));
    api.waitWhile = (check) => here(game.waitWhile(() => born !== generation || check()));
    const only = (run: () => unknown) => () => (born === generation ? run() : undefined);
    api.after = (seconds, run, name) => game.after(seconds, only(run), name);
    api.every = (seconds, run, name) => game.every(seconds, only(run), name);
    return api;
  };
  load(data.levelScripts, null);
  data.objects.forEach((o, i) => load(o.scripts ?? [], meshes[i]));

  // エラーが出たスクリプトは止める(毎フレーム同じエラーが出ないように)
  const call = (s: Instance, fn: "start" | "update" | "command", arg?: number | string) => {
    const fail = (e: unknown) => {
      if (fn === "update" && !s.update) return; // 止めた後に届いたエラー
      send("error", `${s.name} (${s.obj?.name ?? "全体/レベル"}) ${fn}: ${e}`,
        s.block?.() ? { file: s.id, block: s.block() } : { file: s.id, line: lineOf(e) });
      s.update = undefined;
    };
    try {
      const api = globals.has(s) ? game : (s.api ??= levelApi());
      const result = s[fn]?.(s.obj, api, arg) as Promise<unknown> | undefined;
      result?.catch?.(fail); // asyncの関数
    } catch (e) {
      fail(e);
    }
  };
  const changeLevel = (level: (typeof levels)[number]) => {
    generation++;
    spawned.clear();
    game.scenario.stop();
    started.clear();
    levelId = level.id;
    game.local = initialValues(level.variables);
    [...sources.keys()].forEach((mesh) => destroy(mesh));
    instances = instances.filter((s) => globals.has(s));
    born = [];
    for (const c of [perspective, flat]) {
      c.position.set(0, 5, 8);
      c.lookAt(0, 0, 0);
    }
    const objects = structuredClone(level.objects);
    const made = objects.map((o) => add(o, scene, true));
    objects.forEach((o, i) => { if (o.master) byId.get(o.master)?.add(made[i]); });
    active = objects.filter((o) => o.camera).sort((a, b) => a.camera!.no - b.camera!.no)[0];
    releaseModels(data.objects);
    sounds.sync(data.objects, data.files);
    const first = instances.length;
    ui.setLevel([...(data.globalUi ?? []), ...(level.ui ?? [])]);
    load(level.scripts ?? [], null);
    instances.slice(first).forEach((s) => call(s, "start"));
  };
  await Promise.all(meshes.map((m) => m.userData.ready)); // モデルがそろってから始める
  await hideLoading();
  physics.sync(); // startの中で力を加えられるように、先に作る
  instances.forEach((s) => call(s, "start"));
  // カメラのオブジェクトをスクリプトで動かすと、視点も動く
  const follow = () => {
    useLens();
    const eye = active && byId.get(active.id);
    if (!eye) return;
    eye.updateWorldMatrix(true, false);
    eye.matrixWorld.decompose(camera.position, camera.quaternion, new THREE.Vector3());
  };
  const batching = createInstancing(scene);
  let scale = 1;
  /** 描く前に、画質・LOD・まとめ描きを反映する */
  const draw = () => {
    const now = quality.current;
    if (now.scale !== scale) {
      renderer.setPixelRatio(scale = now.scale);
      resize();
    }
    sources.forEach((o, mesh) => {
      if (o.type === "model") updateLod(mesh, camera, lod.enabled && o.lod !== false, [lod.near * now.lod, lod.far * now.lod]);
    });
    batching.update(sources, instancing);
    templates.draw();
    renderer.render(scene, camera);
  };
  let last: number | undefined;
  // 開発用の引き出し(エディタの再生ウィンドウ)からの操作と、状態の送信
  let paused = false, step = false, watching = false, sent = 0, frames = 0, fps = 0, since = 0;
  const show = (v: unknown) => { try { return JSON.stringify(v) ?? String(v); } catch { return String(v); } };
  addEventListener("message", (e) => {
    if (!fromEditor(e) || !e.data?.egmDev) return;
    const { egmDev, value } = e.data;
    if (egmDev === "watch") watching = !!value;
    if (egmDev === "pause") paused = !paused;
    if (egmDev === "step") step = true;
    if (egmDev === "reload") next = levels.find((l) => l.id === levelId);
    if (egmDev === "level") next = levels.find((l) => l.id === value);
  });
  const report = (time: number) => {
    frames++;
    if (time - since >= 1000) { fps = Math.round((frames * 1000) / (time - since)); frames = 0; since = time; }
    if (!watching || time - sent < 250) return;
    sent = time;
    const xyz = (v: THREE.Vector3) => v.toArray().map((n) => Math.round(n * 100) / 100).join(", ");
    parent.postMessage({ egm: "state", state: {
      fps, paused, count: data.objects.length, draws: renderer.info.render.calls, triangles: renderer.info.render.triangles, quality: quality.current.name, level: levelId, levels: levels.map((l) => ({ id: l.id, name: l.name })),
      vars: [...Object.entries(game.vars).map(([k, v]) => `${k} = ${show(v)}`), ...Object.entries(game.local).map(([k, v]) => `(ローカル) ${k} = ${show(v)}`)],
      objects: data.objects.slice(0, 200).map((o) => `${byId.get(o.id)!.name}(${xyz(byId.get(o.id)!.position)})`),
    } }, "*");
  };
  renderer.setAnimationLoop((time) => {
    const dt = last === undefined ? 0 : Math.min((time - last) / 1000, 0.1);
    last = time;
    quality.frame(time);
    report(time);
    // 一時停止中は描くだけ。コマ送りは1フレームだけ進める
    // UIのレイヤーでの一時停止中も、時間とスクリプトは進めない
    if ((paused || ui.paused()) && !step && !next) {
      ui.frame();
      follow(); // タイトル画面で止めていてもカメラを使う
      sounds.update(camera, (id) => byId.get(id));
      draw();
      input.endFrame();
      return;
    }
    const advance = paused ? 1 / 60 : dt;
    step = false;
    elapsed += advance;
    const due = timers.filter((t) => t.at <= elapsed);
    timers = timers.filter((t) => t.at > elapsed);
    due.forEach((t) => t.resolve());
    runWatches();
    runJobs();
    for (const { name, target } of mail.splice(0)) {
      for (const s of [...instances]) {
        const to = target == null || target === "" || (typeof target === "string" ? s.obj?.name === target : s.obj === target);
        if (s.command && to && instances.includes(s)) call(s, "command", name);
      }
    }
    if (next) {
      const level = next;
      next = undefined;
      changeLevel(level);
    }
    // メッセージエリアにアタッチしたシナリオは、そのUIが表示されたら再生する
    const areas = ui.shownAreas();
    for (const key of started) if (!areas.some((a) => a.area === key)) started.delete(key);
    const waitingArea = areas.find((a) => !started.has(a.area));
    if (waitingArea) {
      areas.forEach((x) => started.add(x.area)); // 同時に再生できるのは1つ
      game.scenario.playIn(waitingArea.sef, waitingArea.area).catch((e: unknown) => send("error", `シナリオ: ${e}`));
    }
    const fresh = born;
    born = [];
    if (fresh.length) {
      const first = instances.length;
      fresh.forEach((mesh) => load(sources.get(mesh)?.scripts ?? [], mesh));
      instances.slice(first).forEach((s) => call(s, "start"));
    }
    instances.forEach((s) => call(s, "update", advance));
    templates.update(advance);
    physics.step(advance);
    ui.frame();
    follow();
    sounds.update(camera, (id) => byId.get(id));
    draw();
    input.endFrame();
  });
}

let started = false;
addEventListener("message", (e) => {
  if (!fromEditor(e) || started || !e.data?.egmData) return;
  started = true;
  hideLoading = showLoading();
  run(e.data.egmData).catch((error) => { void hideLoading(); send("error", String(error)); });
});
send("ready");
