/* Mi Chiqui · acceso compartido por enlace y QR */
(function () {
  const SUPABASE_URL = "https://efhpksvvciikgemmdphs.supabase.co";
  const SUPABASE_KEY = "sb_publishable_EiYPHhXJR-0oCCnnS60u4w_8yA1vx4x";
  const SPACE_KEY = "miChiquiSpaceId";
  let client;

  function addStyles() {
    if (document.getElementById("mc-cloud-styles")) return;
    const style = document.createElement("style");
    style.id = "mc-cloud-styles";
    style.textContent = `
      #mc-cloud-gate{position:fixed;inset:0;z-index:99999;background:#f9eef2;display:flex;align-items:center;justify-content:center;padding:22px;box-sizing:border-box;font-family:Montserrat,Arial,sans-serif;color:#684354}
      #mc-cloud-card{width:min(100%,410px);background:#fffafc;border:1px solid #ebcad8;border-radius:24px;padding:28px 22px;box-sizing:border-box;text-align:center;box-shadow:0 12px 38px #a45d7820}
      #mc-cloud-card h1{font-family:'Cormorant Garamond',Georgia,serif;font-size:34px;font-weight:500;margin:0 0 8px}
      #mc-cloud-card p{font-size:13px;line-height:1.6;margin:8px 0 18px}
      #mc-cloud-card button{width:100%;border:0;border-radius:15px;background:#c77f9d;color:white;padding:14px 12px;font:500 14px Montserrat,Arial;cursor:pointer;margin-top:10px}
      #mc-cloud-card button.mc-secondary{background:#f2dce5;color:#78475c}
      #mc-cloud-status{font-size:12px;min-height:20px;margin-top:12px;color:#9b5573}
      #mc-cloud-gate[hidden]{display:none}
      #mc-cloud-share-wrap{position:fixed;z-index:9998;left:0;right:0;bottom:18px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:0 auto;padding:0 12px;box-sizing:border-box;opacity:1;transform:translateY(0);transition:opacity .35s ease,transform .35s ease}#mc-cloud-share-wrap.mc-share-hidden{opacity:0;transform:translateY(12px);pointer-events:none}
      #mc-cloud-share-wrap button{border:0;border-radius:999px;background:#c77f9d;color:#fff;padding:11px 17px;box-shadow:0 5px 18px #68435420;font:500 12px Montserrat,Arial;cursor:pointer}
      #mc-cloud-share-wrap button.mc-copy{background:#f2dce5;color:#78475c}
      #mc-cloud-qr-overlay{position:fixed;inset:0;z-index:100000;background:#68435499;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box}
      #mc-cloud-qr-card{width:min(100%,340px);background:#fffafc;border:1px solid #ebcad8;border-radius:24px;padding:24px;box-sizing:border-box;text-align:center;color:#684354;font-family:Montserrat,Arial,sans-serif}
      #mc-cloud-qr-card h2{font-family:'Cormorant Garamond',Georgia,serif;font-size:30px;font-weight:500;margin:0 0 8px}
      #mc-cloud-qr{display:flex;justify-content:center;align-items:center;background:white;padding:12px;border-radius:14px;margin:18px auto;min-height:220px}
      #mc-cloud-qr img,#mc-cloud-qr canvas{max-width:100%;height:auto}
      #mc-cloud-qr-card p{font-size:12px;line-height:1.6}
      #mc-cloud-qr-card button{width:100%;border:0;border-radius:15px;background:#c77f9d;color:white;padding:13px;font:500 13px Montserrat,Arial;cursor:pointer;margin-top:10px}
    `;
    document.head.appendChild(style);
  }

  function makeGate() {
    addStyles();
    let gate = document.getElementById("mc-cloud-gate");
    if (gate) return gate;
    gate = document.createElement("div");
    gate.id = "mc-cloud-gate";
    gate.innerHTML = '<div id="mc-cloud-card"><h1>Nuestro espacio</h1><div id="mc-cloud-actions"><button id="mc-cloud-create">Crear un espacio</button><button id="mc-cloud-join" class="mc-secondary">Entrar con invitación</button></div><div id="mc-cloud-status"></div></div>';
    document.body.appendChild(gate);
    return gate;
  }

  function status(message) {
    const el = document.getElementById("mc-cloud-status");
    if (el) el.textContent = message;
  }

  // Sincronizacion de los datos guardados en localStorage entre todos los dispositivos.
  const sharedPrefix = "miChiqui";
  let applyingCloudData = false;
  let sharedChannel = null;
  const originalSetItem = Storage.prototype.setItem;
  const originalRemoveItem = Storage.prototype.removeItem;

  function isSharedKey(key) {
    return typeof key === "string" && key.startsWith(sharedPrefix) && key !== SPACE_KEY;
  }

  function mergeSharedValues(localValue, cloudValue, key) {
    if (localValue == null) return cloudValue;
    if (cloudValue == null) return localValue;
    let localData, cloudData;
    try { localData = JSON.parse(localValue); cloudData = JSON.parse(cloudValue); }
    catch (_) { return localValue; }

    if (Array.isArray(localData) && Array.isArray(cloudData)) {
      const merged = cloudData.slice();
      const identity = item => {
        if (item && typeof item === "object") {
          if (item.id != null) return "id:" + item.id;
          if (item.date && (item.name || item.title)) return "date:" + item.date + "|" + (item.name || item.title);
          if (item.text) return "text:" + item.text;
          if (item.song) return "song:" + item.song + "|" + (item.artist || "");
          if (item.title && item.content) return "letter:" + item.title + "|" + item.content;
        }
        return "json:" + JSON.stringify(item);
      };
      const positions = new Map(merged.map((item, index) => [identity(item), index]));
      localData.forEach(item => {
        const id = identity(item);
        if (positions.has(id)) {
          const index = positions.get(id);
          merged[index] = Object.assign({}, merged[index], item);
        } else {
          positions.set(id, merged.length);
          merged.push(item);
        }
      });
      return JSON.stringify(merged);
    }

    if (localData && cloudData && typeof localData === "object" && typeof cloudData === "object") {
      if (key === "miChiquiDailyHistory") {
        const merged = Object.assign({}, cloudData);
        Object.keys(localData).forEach(day => {
          if (!merged[day]) { merged[day] = localData[day]; return; }
          const combined = Object.assign({}, merged[day], localData[day]);
          ["visits", "letters", "appEntries", "emotionEntries"].forEach(field => {
            const a = Array.isArray(merged[day][field]) ? merged[day][field] : [];
            const b = Array.isArray(localData[day][field]) ? localData[day][field] : [];
            const seen = new Set(a.map(item => JSON.stringify(item)));
            combined[field] = a.concat(b.filter(item => !seen.has(JSON.stringify(item))));
          });
          merged[day] = combined;
        });
        return JSON.stringify(merged);
      }
      return JSON.stringify(Object.assign({}, cloudData, localData));
    }
    return localValue;
  }

  async function writeSharedValue(key, value) {
    if (!client || !window.miChiquiSpaceId || applyingCloudData || !isSharedKey(key)) return;
    try {
      const result = await client.from("couple_shared_data").upsert({
        space_id: window.miChiquiSpaceId,
        data_key: key,
        data: { value: value },
        updated_at: new Date().toISOString()
      }, { onConflict: "space_id,data_key" });
      if (result.error) console.error("Mi Chiqui sincronizacion:", result.error);
    } catch (error) { console.error("Mi Chiqui sincronizacion:", error); }
  }

  Storage.prototype.setItem = function(key, value) {
    originalSetItem.call(this, key, value);
    if (this === window.localStorage && isSharedKey(String(key))) writeSharedValue(String(key), String(value));
  };
  Storage.prototype.removeItem = function(key) {
    originalRemoveItem.call(this, key);
    if (this === window.localStorage && isSharedKey(String(key))) writeSharedValue(String(key), "__MI_CHIQUI_DELETED__");
  };

  async function setupSharedData(spaceId) {
    try {
      const result = await client.from("couple_shared_data").select("data_key,data").eq("space_id", spaceId);
      if (result.error) throw result.error;
      const cloudRows = result.data || [];
      const cloudKeys = new Set(cloudRows.map(row => row.data_key));
      applyingCloudData = true;
      for (const row of cloudRows) {
        const key = row.data_key;
        if (!isSharedKey(key)) continue;
        const cloudValue = row.data && row.data.value;
        if (cloudValue === "__MI_CHIQUI_DELETED__") {
          originalRemoveItem.call(localStorage, key);
          continue;
        }
        const localValue = localStorage.getItem(key);
        const merged = mergeSharedValues(localValue, typeof cloudValue === "string" ? cloudValue : JSON.stringify(cloudValue), key);
        originalSetItem.call(localStorage, key, merged);
      }
      applyingCloudData = false;

      const localKeys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (isSharedKey(key)) localKeys.push(key);
      }
      for (const key of localKeys) {
        if (!cloudKeys.has(key)) {
          await writeSharedValue(key, localStorage.getItem(key));
        } else {
          const row = cloudRows.find(item => item.data_key === key);
          const cloudValue = row && row.data && row.data.value;
          const localValue = localStorage.getItem(key);
          if (cloudValue !== localValue) await writeSharedValue(key, localValue);
        }
      }

      if (sharedChannel) client.removeChannel(sharedChannel);
      sharedChannel = client.channel("mi-chiqui-shared-" + spaceId)
        .on("postgres_changes", {
          event: "*", schema: "public", table: "couple_shared_data",
          filter: "space_id=eq." + spaceId
        }, payload => {
          const row = payload.new;
          if (!row || !isSharedKey(row.data_key)) return;
          const value = row.data && row.data.value;
          applyingCloudData = true;
          if (value === "__MI_CHIQUI_DELETED__") originalRemoveItem.call(localStorage, row.data_key);
          else if (typeof value === "string") originalSetItem.call(localStorage, row.data_key, value);
          applyingCloudData = false;
          window.dispatchEvent(new CustomEvent("miChiquiSharedDataChanged", { detail: { key: row.data_key } }));
        })
        .subscribe();
      console.log("Mi Chiqui: datos compartidos conectados.");
    } catch (error) {
      applyingCloudData = false;
      console.error("Mi Chiqui: no se pudieron cargar los datos compartidos.", error);
    }
  }

  function enterSpace(spaceId) {
    localStorage.setItem(SPACE_KEY, spaceId);
    window.miChiquiSupabase = client;
    window.miChiquiSpaceId = spaceId;
    const gate = document.getElementById("mc-cloud-gate");
    if (gate) gate.hidden = true;
    setupSharedData(spaceId);
    document.dispatchEvent(new CustomEvent("miChiquiCloudReady"));
  }

  function showQr(url) {
    const old = document.getElementById("mc-cloud-qr-overlay");
    if (old) old.remove();
    const overlay = document.createElement("div");
    overlay.id = "mc-cloud-qr-overlay";
    overlay.innerHTML = '<div id="mc-cloud-qr-card"><h2>Nuestro espacio</h2><p>Escaneá este código con la cámara del celular para abrir la invitación.</p><div id="mc-cloud-qr"></div><button id="mc-cloud-qr-close" type="button">Cerrar</button></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener("click", function (event) {
      if (event.target === overlay || event.target.id === "mc-cloud-qr-close") overlay.remove();
    });
    const target = document.getElementById("mc-cloud-qr");
    if (window.QRCode) {
      new window.QRCode(target, { text: url, width: 220, height: 220, colorDark: "#684354", colorLight: "#ffffff", correctLevel: window.QRCode.CorrectLevel.M });
    } else {
      target.textContent = "No se pudo cargar el generador del QR. Usá la opción de copiar enlace.";
    }
  }

  function addShareButton(code) {
    if (!code) return;
    const inviteUrl = new URL(window.location.href);
    inviteUrl.searchParams.set("invite", code);
    inviteUrl.hash = "";
    window.miChiquiInviteUrl = inviteUrl.toString();
    if (document.getElementById("mc-cloud-share-wrap")) return;
    const wrap = document.createElement("div");
    wrap.id = "mc-cloud-share-wrap";
    wrap.innerHTML = '<button id="mc-cloud-show-qr" type="button">Mostrar código QR</button><button id="mc-cloud-copy-link" class="mc-copy" type="button">Copiar enlace</button>';
    document.body.appendChild(wrap);
    const next = document.getElementById("nextButton");
    if (next) next.addEventListener("click", function () {
      wrap.classList.add("mc-share-hidden");
      window.setTimeout(function () { wrap.remove(); }, 400);
    }, { once: true });
    document.getElementById("mc-cloud-show-qr").addEventListener("click", function () {
      showQr(window.miChiquiInviteUrl);
    });
    document.getElementById("mc-cloud-copy-link").addEventListener("click", async function () {
      try {
        await navigator.clipboard.writeText(window.miChiquiInviteUrl);
        this.textContent = "Enlace copiado";
      } catch (error) {
        window.prompt("Copiá este enlace para compartirlo:", window.miChiquiInviteUrl);
      }
    });
  }

  async function loadInviteButton() {
    try {
      const result = await client.rpc("get_my_space_invite_code");
      if (result.error) throw result.error;
      let code = result.data;
      if (Array.isArray(code)) code = code[0] && (code[0].invite_code || code[0].get_my_space_invite_code);
      if (code && typeof code === "object") code = code.invite_code || code.get_my_space_invite_code;
      if (!code) throw new Error("La invitación no devolvió un código.");
      addShareButton(String(code));
    } catch (error) {
      console.error("Mi Chiqui invitacion:", error);
    }
  }

  async function start() {
    makeGate();
    try {
      if (!window.supabase || !window.supabase.createClient) throw new Error("No se pudo cargar el servicio de conexion. Revisa tu conexion a internet.");
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
      let sessionResult = await client.auth.getSession();
      if (sessionResult.error) throw sessionResult.error;
      if (!sessionResult.data.session) {
        status("Preparando tu acceso...");
        const authResult = await client.auth.signInAnonymously();
        if (authResult.error) throw authResult.error;
      }

      let savedSpace = localStorage.getItem(SPACE_KEY);
      const current = await client.auth.getUser();
      if (current.error || !current.data.user) throw current.error || new Error("No encontramos tu usuario.");

      if (!savedSpace) {
        status("Buscando nuestro espacio...");
        const membership = await client.from("couple_members").select("space_id").eq("user_id", current.data.user.id).maybeSingle();
        if (membership.error) throw membership.error;
        if (membership.data) {
          savedSpace = membership.data.space_id;
          localStorage.setItem(SPACE_KEY, savedSpace);
        }
      }

      if (savedSpace) {
        enterSpace(savedSpace);
        loadInviteButton();
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const inviteCode = (params.get("invite") || "6FC139A1").trim().toUpperCase();
      if (inviteCode) {
        status("Aceptando la invitación...");
        const joined = await client.rpc("join_space_with_code", { p_invite_code: inviteCode });
        if (joined.error) throw joined.error;
        if (!joined.data) throw new Error("No pudimos confirmar la invitación.");
        // Conservamos el código de invitación en la dirección para que la pantalla de inicio
        // de iOS pueda volver a abrir el espacio aunque Safari y la app instalada
        // no compartan el mismo almacenamiento local.
        enterSpace(joined.data);
        loadInviteButton();
        return;
      }

      status("Para entrar, abrí el enlace de invitación que te compartieron.");
      document.getElementById("mc-cloud-actions").innerHTML = '<p>Necesitás abrir el enlace o escanear el código QR de invitación para entrar a nuestro espacio.</p>';
    } catch (error) {
      console.error("Mi Chiqui conexion:", error);
      status(error.message || "No pudimos conectar. Actualiza la pagina e intenta de nuevo.");
    }
  }

  async function createSpace() {
    status("Creando nuestro espacio...");
    const result = await client.rpc("create_my_space");
    if (result.error) { status(result.error.message || "No se pudo crear el espacio."); return; }
    const row = Array.isArray(result.data) ? result.data[0] : result.data;
    if (!row || !row.space_id || !row.invite_code) { status("El espacio se creo, pero no pudimos preparar la invitación."); return; }
    enterSpace(row.space_id);
    addShareButton(row.invite_code);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
