(function(){
  function buildPdfFromJpeg(bytes, w, h){
    const ptW = 595.28, ptH = Math.max(420, (h / w) * ptW);
    const enc = new TextEncoder(), chunks = [], offsets = [0];
    let len = 0;
    const pushStr = s => { const b = enc.encode(s); chunks.push(b); len += b.length; };
    const pushBytes = b => { chunks.push(b); len += b.length; };
    const obj = (id, body) => { offsets[id] = len; pushStr(`${id} 0 obj\n${body}\nendobj\n`); };

    pushStr("%PDF-1.4\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW.toFixed(2)} ${ptH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    offsets[4] = len;
    pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
    pushBytes(bytes);
    pushStr("\nendstream\nendobj\n");
    const stream = `q ${ptW.toFixed(2)} 0 0 ${ptH.toFixed(2)} 0 0 cm /Im0 Do Q\n`;
    obj(5, `<< /Length ${stream.length} >>\nstream\n${stream}endstream`);

    const xref = len;
    pushStr(`xref\n0 6\n0000000000 65535 f \n`);
    for(let i=1;i<=5;i++) pushStr(String(offsets[i]).padStart(10,"0") + " 00000 n \n");
    pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);

    const out = new Uint8Array(len);
    let p = 0;
    for(const c of chunks){ out.set(c, p); p += c.length; }
    return new Blob([out], { type: "application/pdf" });
  }

  function findDbFromStorage(){
    if(window.db && Array.isArray(window.db.loans)) return window.db;
    try{
      if(typeof db !== "undefined" && db && Array.isArray(db.loans)) return db;
    }catch(_){}
    try{
      for(let i=0;i<localStorage.length;i++){
        const k = localStorage.key(i);
        const raw = localStorage.getItem(k);
        if(!raw || raw[0] !== "{") continue;
        const parsed = JSON.parse(raw);
        if(parsed && Array.isArray(parsed.loans)){
          parsed.clients = Array.isArray(parsed.clients) ? parsed.clients : [];
          return parsed;
        }
      }
    }catch(_){}
    return { loans: [], clients: [], company: "PRÉSTAMOS LGM" };
  }

  function parseMoneyToCents(txt){
    if(!txt) return null;
    const clean = String(txt).replace(/[^\d.-]/g, "");
    const n = Number(clean);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  }

  function parseDomFallback(){
    const sel = document.getElementById("receiptLoanSelect");
    const opt = sel && sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
    const label = (opt && opt.textContent) ? opt.textContent.trim() : "";
    const parts = label.split(" - ");
    const loanId = (sel && sel.value) || parts[0] || "RECIBO";
    const clientName = parts.slice(1).join(" - ").trim() || "Cliente";
    const cardText = (document.body.innerText || "");
    const capMatch = cardText.match(/Capital:\s*([^\n|]+)/i);
    const rateMatch = cardText.match(/Tasa:\s*([^\n|]+)/i);
    const lastMatch = cardText.match(/Último abono:\s*([^\n]+)/i);
    const balMatch = cardText.match(/Saldo:\s*([^\n]+)/i);
    const lastRaw = lastMatch ? lastMatch[1].trim() : "";
    const lastAmtMatch = lastRaw.match(/(RD\$[\d,]+(?:\.\d{2})?|\$[\d,]+(?:\.\d{2})?)/i);
    const lastDateMatch = lastRaw.match(/\(([^)]+)\)/);
    return {
      loan: {
        id: loanId,
        clientId: "",
        rate: rateMatch ? rateMatch[1].replace("%","").trim() : "0",
        principalText: capMatch ? capMatch[1].trim() : "—",
        balanceText: balMatch ? balMatch[1].trim() : "—",
        payments: lastAmtMatch ? [{ date: lastDateMatch ? lastDateMatch[1] : "", method: "Efectivo", applyTo: "Capital / Interés", amountText: lastAmtMatch[1] }] : []
      },
      client: { first: clientName, last: "", id: "" }
    };
  }

  window.printReceiptNow = async function(){
    try{
      const sel = document.getElementById("receiptLoanSelect");
      const loanId = (sel && sel.value) || window._recLoanId || "";
      const dbRef = findDbFromStorage();
      const loans = Array.isArray(dbRef.loans) ? dbRef.loans : [];
      const clients = Array.isArray(dbRef.clients) ? dbRef.clients : [];
      let l = loans.find(x => String(x.id) === String(loanId)) || loans[0] || null;
      let c = l ? (clients.find(x => String(x.id) === String(l.clientId)) || {}) : {};

      if(!l){
        const fb = parseDomFallback();
        l = fb.loan;
        c = fb.client;
      }

      let payments = Array.isArray(l.payments) ? l.payments.slice() : [];
    if (!payments.length && Array.isArray(dbRef.payments)) {
      payments = dbRef.payments.filter(p => String(p.loanId || p.creditId || p.clientId) === String(l.id) || String(p.clientId) === String(l.clientId));
    }
      const lp = payments[payments.length - 1] || null;
      const fmtSafe = v => (typeof fmt === "function") ? fmt(v || 0) : ("$" + Number((v || 0)/100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      const clientName = `${c.first || ""} ${c.last || ""}`.trim() || "Cliente";
  const photoSrc = c.photo || c.foto || c.fotoCliente || c.imagen || c.image || c.photoUrl || c.photoData || c.photoBase64 || c.fotoUrl || c.imagenUrl || c.avatar || c.picture || c.img || l.clientPhoto || l.fotoCliente || "";
  let clientImg = null;
  if (photoSrc) {
    clientImg = await new Promise(resolve => {
      const img = new Image();
      if (!photoSrc.startsWith("data:")) img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = photoSrc;
    });
  }

      const principalCents = l.principalCents != null ? Number(l.principalCents) : parseMoneyToCents(l.principalText);
      const interestCents = l.interestCents != null ? Number(l.interestCents) : 0;
      const totalWithInterestCents = (principalCents != null) ? (principalCents + interestCents) : null;
      const paidCents = l.paidCents != null ? Number(l.paidCents) : payments.reduce((a,b) => a + (Number(b.amountCents) || 0), 0);
      const capitalDueCents = l.remainingCapitalCents != null ? Number(l.remainingCapitalCents) : (principalCents != null ? Math.max(0, principalCents - paidCents) : null);
      const pendingInterestCents = l.pendingInterestCents != null ? Number(l.pendingInterestCents) : Math.max(0, interestCents);
      const totalBalanceCents = l.totalBalanceCents != null ? Number(l.totalBalanceCents) : ((capitalDueCents != null) ? (capitalDueCents + pendingInterestCents) : parseMoneyToCents(l.balanceText));

      const group1 = [
        ["ID del crédito", String(l.id || "—")],
        ["Fecha del crédito", String(l.startDate || l.date || "—")],
        ["Próxima cuota", String(l.nextDueDate || "—")],
        ["Vencimiento", String(l.dueDate || "—")],
        ["Cuotas vencidas", String(l.overdueCount ?? "0")],
        ["Interés", `${Number(l.rate ?? 0).toFixed(1)} %`],
        ["Total intereses", interestCents != null ? fmtSafe(interestCents) : "—"],
        ["Cuotas pagadas", `${payments.length}/${l.installments || payments.length || 1}`],
        ["Frecuencia", String(l.frequency || "—")],
        ["Valor cuota", l.installmentCents != null ? fmtSafe(l.installmentCents) : (l.principalText || "—")],
        ["Total prestado", principalCents != null ? fmtSafe(principalCents) : (l.principalText || "—")],
        ["Prestado + intereses", totalWithInterestCents != null ? fmtSafe(totalWithInterestCents) : "—"],
        ["Total abonado", l.paidText || (paidCents != null ? fmtSafe(paidCents) : "—")]
      ];

      const group2 = [
        ["Deuda a capital", capitalDueCents != null ? fmtSafe(capitalDueCents) : "—"],
        ["Interés pendiente", pendingInterestCents != null ? fmtSafe(pendingInterestCents) : "—"],
        ["Saldo total", totalBalanceCents != null ? fmtSafe(totalBalanceCents) : (l.balanceText || "—")]
      ];

      const W = 794, rowH = 54;
    const cardH = 180;
    const H = 240 + group1.length * rowH + 46 + group2.length * rowH + 120 + (payments.length * cardH) + 80;
      const canvas = document.createElement("canvas");
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
  const boxX = 54, boxY = 40, boxW = 132, boxH = 156;
  ctx.fillStyle = "#f3f4f6";
  ctx.fillRect(boxX, boxY, boxW, boxH);
  if (clientImg) {
    const imgRatio = clientImg.width / clientImg.height;
    const boxRatio = boxW / boxH;
    let sx = 0, sy = 0, sw = clientImg.width, sh = clientImg.height;
    if (imgRatio > boxRatio) { sw = clientImg.height * boxRatio; sx = (clientImg.width - sw) / 2; }
    else { sh = clientImg.width / boxRatio; sy = (clientImg.height - sh) / 2; }
    ctx.drawImage(clientImg, sx, sy, sw, sh, boxX, boxY, boxW, boxH);
  } else {
    ctx.fillStyle = "#666666"; ctx.font = "24px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("Sin foto", boxX + boxW / 2, boxY + boxH / 2 + 8);
  }
  ctx.strokeStyle = "#111111"; ctx.lineWidth = 3; ctx.strokeRect(boxX, boxY, boxW, boxH);
  const headerX = clientImg ? 214 : 54;

      ctx.fillStyle = "#111111";
      ctx.font = "34px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("Nombre", headerX, 92);
      ctx.textAlign = "right";
      ctx.fillText(clientName, W - 54, 92);

      ctx.font = "30px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("ID", headerX, 146);
      ctx.textAlign = "right";
      ctx.fillText(String(c.id || l.clientId || "—"), W - 54, 146);

      let y = 258;
      for(const [k, v] of group1){
        ctx.fillStyle = "#222222"; ctx.font = "31px sans-serif"; ctx.textAlign = "left";
        ctx.fillText(k, 54, y);
        ctx.fillStyle = "#111111"; ctx.font = "33px sans-serif"; ctx.textAlign = "right";
        ctx.fillText(v, W - 54, y);
        y += rowH;
      }

      y += 6;
      ctx.strokeStyle = "#d1d5db"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(54, y); ctx.lineTo(W - 54, y); ctx.stroke();
      y += 54;

      for(const [k, v] of group2){
        ctx.fillStyle = "#222222"; ctx.font = "31px sans-serif"; ctx.textAlign = "left";
        ctx.fillText(k, 54, y);
        ctx.fillStyle = "#111111"; ctx.font = "33px sans-serif"; ctx.textAlign = "right";
        ctx.fillText(v, W - 54, y);
        y += rowH;
      }

      y += 8;
      ctx.strokeStyle = "#d1d5db"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(54, y); ctx.lineTo(W - 54, y); ctx.stroke();

      // Resumen e historial individual de abonos
    y += 14;
    ctx.fillStyle = "#111111"; ctx.font = "bold 32px sans-serif"; ctx.textAlign = "left";
    ctx.fillText("Historial de Abonos", 54, y);
    ctx.font = "26px sans-serif"; ctx.fillStyle = "#444444";
    ctx.textAlign = "right";
    ctx.fillText("Total: " + fmtSafe(paidCents) + " (" + payments.length + " abonos)", W - 54, y);
    y += 32;

    if (!payments.length) {
      ctx.fillStyle = "#666666"; ctx.font = "28px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("Sin abonos registrados", 54, y + 30);
      y += 70;
    } else {
      payments.forEach((pago, idx) => {
        const cardY = y;
        const cardX = 44;
        const cardW = W - 88;

        // Fondo y borde de tarjeta
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cardX, cardY, cardW, 164);
        ctx.strokeStyle = "#d1d5db";
        ctx.lineWidth = 2;
        ctx.strokeRect(cardX, cardY, cardW, 164);

        // Número en círculo
        ctx.fillStyle = "#f3f4f6";
        ctx.beginPath();
        ctx.arc(cardX + 28, cardY + 34, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#111111";
        ctx.font = "bold 22px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(idx + 1), cardX + 28, cardY + 41);

        // Barra vertical izquierda
        ctx.fillStyle = "#111111";
        ctx.fillRect(cardX + 62, cardY + 18, 4, 128);

        // Columna izquierda: Fecha del pago y Abono a
        const leftX = cardX + 80;
        ctx.textAlign = "left";
        ctx.fillStyle = "#666666"; ctx.font = "20px sans-serif";
        ctx.fillText("Fecha del pago", leftX, cardY + 36);
        ctx.fillStyle = "#111111"; ctx.font = "bold 24px sans-serif";
        ctx.fillText(String(pago.date || "—"), leftX, cardY + 64);

        ctx.fillStyle = "#666666"; ctx.font = "20px sans-serif";
        ctx.fillText("Abono a", leftX, cardY + 104);
        ctx.fillStyle = "#111111"; ctx.font = "bold 24px sans-serif";
        ctx.fillText(String(pago.applyTo || pago.type || "Solo Interés"), leftX, cardY + 132);

        // Columna derecha: Abonado y Método de Pago
        const rightX = W - 64;
        ctx.textAlign = "right";
        ctx.fillStyle = "#666666"; ctx.font = "20px sans-serif";
        ctx.fillText("Abonado", rightX, cardY + 36);
        ctx.fillStyle = "#111111"; ctx.font = "bold 34px sans-serif";
        const monto = pago.amountText || fmtSafe(pago.amountCents || 0);
        ctx.fillText(String(monto), rightX, cardY + 72);

        ctx.fillStyle = "#666666"; ctx.font = "20px sans-serif";
        ctx.fillText("Método de Pago", rightX, cardY + 108);
        ctx.fillStyle = "#111111"; ctx.font = "bold 24px sans-serif";
        ctx.fillText(String(pago.method || "Efectivo"), rightX, cardY + 136);

        y += cardH;
      });
    }

      const jpgBlob = await new Promise((res, rej) => {
        canvas.toBlob(b => b ? res(b) : rej(new Error("canvas.toBlob falló")), "image/jpeg", 0.92);
      });
      const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const pdfBlob = buildPdfFromJpeg(jpgBytes, W, H);
      const fileName = `recibo-${l.id || "cliente"}.pdf`;

      let shareReason = "";
      const cap = window.Capacitor;
      const Plugins = cap && cap.Plugins ? cap.Plugins : {};

      if (navigator.share && typeof File !== "undefined") {
        const file = new File([pdfBlob], fileName, { type: "application/pdf" });
        const can = !navigator.canShare || navigator.canShare({ files: [file] });
        if (can) {
          try {
            await navigator.share({ files: [file], title: fileName });
            return;
          } catch (e) {
            if (e && e.name === "AbortError") return;
            shareReason = "webShare: " + (e && e.message ? e.message : String(e));
          }
        } else {
          shareReason = "canShare=false";
        }
      } else {
        shareReason = "navigator.share no disponible";
      }

      if (cap && cap.isNativePlatform && cap.isNativePlatform() && Plugins.Share && Plugins.Filesystem) {
        try {
          const base64Pdf = await new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(String(r.result || "").split(",")[1] || "");
            r.onerror = () => rej(r.error || new Error("FileReader error"));
            r.readAsDataURL(pdfBlob);
          });
          await Plugins.Share.share({
            title: fileName,
            text: "Recibo " + clientName + " (" + (l.id || "") + ")",
            url: await (async () => {
        await Plugins.Filesystem.writeFile({ path: fileName, data: base64Pdf, directory: "CACHE", recursive: true });
        const fileUri = await Plugins.Filesystem.getUri({ path: fileName, directory: "CACHE" });
        return fileUri.uri;
      })(),
            dialogTitle: "Compartir o guardar PDF"
          });
          return;
        } catch (e) {
          shareReason += " | CapShare: " + (e && e.message ? e.message : String(e));
        }
      }

      const blobUrl = URL.createObjectURL(pdfBlob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);
      console.log("PDF generado: " + fileName);
    } catch (err) {
      alert("Error al generar PDF: " + (err && err.message ? err.message : err));
    }
  };
  window.print = window.printReceiptNow;
})();
