// ESP STUDIO PRO web flasher. Writes a full ESP STUDIO firmware image (merged .bin) at 0x0
// over Web Serial using esptool-js (Apache-2.0, vendored in assets/vendor).
import { ESPLoader, Transport } from "./vendor/esptool-js-0.8.0.js";

const T = {
  tr: {
    noSerial: "Bu tarayıcı USB seri bağlantıyı desteklemiyor. Bilgisayarda Google Chrome veya Microsoft Edge ile açın (telefon ve Safari desteklemez).",
    pickFile: "Önce BIN dosyasını seçin.",
    tooBig: "Dosya 4 MB'tan büyük. Bu, ESP STUDIO PRO'nun kaydettiği 4 MB tam imaj değil.",
    notImage: "Bu dosya bir ESP32 firmware imajına benzemiyor. ESP STUDIO PRO'dan kaydettiğiniz .bin dosyasını seçin.",
    fileOk: (n, kb, m) => `${n} • ${kb} KB${m ? " • model: " + m : ""}`,
    connecting: "Cihaza bağlanılıyor…",
    connected: (c) => `Bağlandı: ${c}`,
    mismatch: (f, c) => `Dosya ${f} için, bağlı kart ise ${c}. Yanlış modele yazılan imaj kartı çalışmaz hale getirir (USB'den yeniden yazılarak düzeltilebilir).`,
    unknownModel: "Dosya adından model anlaşılamadı. Bağlı kartın doğru model olduğundan emin olun.",
    writing: (p) => `Yazılıyor… %${p}`,
    done: "Tamamlandı. Kart yeniden başlatıldı. Şimdi uygulamadan ESP-STUDIO Wi-Fi ağına bağlanıp kurulumu yapın.",
    failed: (e) => `Hata: ${e}`,
    cancelled: "Port seçilmedi.",
    noPort: "Kart listede yoksa: BOOT düğmesine basılı tutarak USB'yi takın, sonra tekrar deneyin. Veri aktarımı yapan bir USB kablosu kullanın.",
  },
  en: {
    noSerial: "This browser does not support USB serial. Open this page on a computer in Google Chrome or Microsoft Edge (phones and Safari are not supported).",
    pickFile: "Choose the BIN file first.",
    tooBig: "The file is larger than 4 MB. It is not the 4 MB full image saved by ESP STUDIO PRO.",
    notImage: "This file does not look like an ESP32 firmware image. Choose the .bin file you saved from ESP STUDIO PRO.",
    fileOk: (n, kb, m) => `${n} • ${kb} KB${m ? " • model: " + m : ""}`,
    connecting: "Connecting to the board…",
    connected: (c) => `Connected: ${c}`,
    mismatch: (f, c) => `The file is for ${f}, but the connected board is ${c}. An image written to the wrong model stops the board from working (it can be fixed by flashing again over USB).`,
    unknownModel: "The model could not be read from the file name. Make sure the connected board is the right model.",
    writing: (p) => `Writing… ${p}%`,
    done: "Done. The board has restarted. Now connect to the ESP-STUDIO Wi-Fi network from the app and finish setup.",
    failed: (e) => `Error: ${e}`,
    cancelled: "No port was selected.",
    noPort: "If the board is not listed: hold the BOOT button while plugging in USB, then try again. Use a USB cable that carries data.",
  },
};
const L = T[document.documentElement.lang] || T.en;
const $ = (id) => document.getElementById(id);
const MAX = 4 * 1024 * 1024;
const MODELS = { C3: "ESP32-C3", C6: "ESP32-C6", S2: "ESP32-S2", S3: "ESP32-S3", WROOM: "ESP32" };

let image = null, model = null, chip = null, loader = null, transport = null;

function status(text, kind = "") {
  const el = $("status");
  el.textContent = text;
  el.dataset.kind = kind;
}
function log(line) {
  const el = $("log");
  el.textContent += line + "\n";
  el.scrollTop = el.scrollHeight;
}
const terminal = { clean() { $("log").textContent = ""; }, writeLine: log, write: (d) => { $("log").textContent += d; } };

function modelFromName(name) {
  // App file names look like ESP_STUDIO_CORE_V153_C3.merged.bin or C3.merged.bin.
  const m = name.toUpperCase().match(/(?:^|[_\-\s.])(WROOM|C3|C6|S2|S3)(?=[_\-\s.]|$)/);
  return m ? MODELS[m[1]] : null;
}
function refresh() {
  const mismatch = image && chip && model && model !== chip;
  $("mismatch").hidden = !mismatch;
  if (mismatch) $("mismatchText").textContent = L.mismatch(model, chip);
  $("flash").disabled = !(image && loader) || (mismatch && !$("override").checked);
}

$("file").addEventListener("change", async (e) => {
  image = null; model = null;
  const f = e.target.files[0];
  if (!f) { $("fileInfo").textContent = ""; refresh(); return; }
  const data = new Uint8Array(await f.arrayBuffer());
  if (data.length > MAX) { status(L.tooBig, "error"); refresh(); return; }
  const magicAt0 = data[0] === 0xe9;
  const magicAt1000 = data.length > 0x1000 && data[0x1000] === 0xe9;
  if (!magicAt0 && !magicAt1000) { status(L.notImage, "error"); refresh(); return; }
  image = data;
  model = modelFromName(f.name);
  $("fileInfo").textContent = L.fileOk(f.name, Math.round(data.length / 1024), model);
  status(model ? "" : L.unknownModel, model ? "" : "warn");
  refresh();
});

$("connect").addEventListener("click", async () => {
  if (!("serial" in navigator)) { status(L.noSerial, "error"); return; }
  let port;
  try { port = await navigator.serial.requestPort(); }
  catch { status(L.cancelled + " " + L.noPort, "warn"); return; }
  try {
    $("connect").disabled = true;
    status(L.connecting);
    transport = new Transport(port, false);
    loader = new ESPLoader({ transport, baudrate: 921600, romBaudrate: 115200, terminal });
    await loader.main();
    chip = loader.chip.CHIP_NAME;
    status(L.connected(chip), "ok");
  } catch (err) {
    status(L.failed(err.message || err) + " " + L.noPort, "error");
    loader = null; chip = null;
    try { await transport.disconnect(); } catch {}
    $("connect").disabled = false;
  }
  refresh();
});

$("override").addEventListener("change", refresh);

$("flash").addEventListener("click", async () => {
  if (!image) { status(L.pickFile, "warn"); return; }
  $("flash").disabled = true;
  $("bar").value = 0;
  try {
    await loader.writeFlash({
      fileArray: [{ data: image, address: 0x0 }],
      flashMode: "keep", flashFreq: "keep", flashSize: "keep",
      eraseAll: $("erase").checked,
      compress: true,
      reportProgress: (_i, written, total) => {
        const p = Math.round((written / total) * 100);
        $("bar").value = p;
        status(L.writing(p));
      },
    });
    await loader.after("hard_reset");
    status(L.done, "ok");
  } catch (err) {
    status(L.failed(err.message || err), "error");
  } finally {
    try { await transport.disconnect(); } catch {}
    loader = null; chip = null;
    $("connect").disabled = false;
    refresh();
  }
});

if (!("serial" in navigator)) {
  status(L.noSerial, "error");
  $("connect").disabled = true;
}
