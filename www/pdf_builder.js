(function(){
  function loadImg(url){
    return new Promise((resolve) => {
      if(!url) return resolve(null);
      const img = new Image();
      if(!url.startsWith("data:") && !url.startsWith("blob:")){
        img.crossOrigin = "anonymous";
      }
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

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

  function blobToBase64(blob){
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || "").split(",")[1] || "");
      r.onerror = () => reject(r.error || new Error("FileReader failed"));
      r.readAsDataURL(blob);
    });
  }

  function rrect(ctx, x, y, w, h, r){
    ctx.beginPath();
    ctx.moveTo(x+r, y);
    ctx.arcTo(x+w, y, x+w, y+h, r);
    ctx.arcTo(x+w, y+h, x, y+h, r);
    ctx.arcTo(x, y+h, x, y, r);
    ctx.arcTo(x, y, x+w, y, r);
    ctx.closePath();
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
        paidText: "—",
        balanceText: balMatch ? balMatch[1].trim() : "—",
        payments: lastAmtMatch ? [{ date: lastDateMatch ? lastDateMatch[1] : "", method: "Efectivo", amountText: lastAmtMatch[1] }] : []
      },
      client: { first: clientName, last: "", id: "", photos: {} },
      company: "PRÉSTAMOS LGM"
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
      let companyName = dbRef.company || "PRÉSTAMOS LGM";

      if(!l){
        const fb = parseDomFallback();
        l = fb.loan;
        c = fb.client;
        companyName = fb.company;
      }

      const payments = Array.isArray(l.payments) ? l.payments : [];
      const lp = payments[payments.length - 1] || null;
      const fmtSafe = v => (typeof fmt === "function") ? fmt(v || 0) : ("RD$" + Number((v || 0)/100).toFixed(2));
      const clientName = `${c.first || ""} ${c.last || ""}`.trim() || "Cliente";

      const logoImg = await loadImg("assets/lgm-prestamos.png");
      const photoUrl = (c.photos && (c.photos.profile || c.photos.front)) || c.photo || "";
      const photoImg = await loadImg(photoUrl);

      const rows = [
        ["ID del crédito", String(l.id || "")],
        ["Fecha del crédito", String(l.startDate || l.date || "—")],
        ["Próxima cuota", String(l.nextDueDate || "—")],
        ["Vencimiento", String(l.dueDate || "—")],
        ["Cuotas vencidas", String(l.overdueCount ?? "0")],
        ["Interés", `${l.rate ?? 0}%`],
        ["Total intereses", l.interestCents != null ? fmtSafe(l.interestCents) : "—"],
        ["Cuotas pagadas", `${payments.length}/${l.installments || payments.length || 1}`],
        ["Frecuencia", String(l.frequency || "—")],
        ["Valor cuota", l.installmentCents != null ? fmtSafe(l.installmentCents) : (l.principalText || "—")],
        ["Total prestado", l.principalCents != null ? fmtSafe(l.principalCents) : (l.principalText || "—")],
        ["Total abonado", l.paidCents != null ? fmtSafe(l.paidCents) : (l.paidText || "—")],
        ["Saldo pendiente", l.remainingCapitalCents != null ? fmtSafe(l.remainingCapitalCents) : (l.balanceText || "—")]
      ];

      const W = 794, rowH = 44;
      const H = 290 + rows.length * rowH + (lp ? 130 : 40) + 120;
      const canvas = document.createElement("canvas");
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = "#111111";
      ctx.font = "bold 28px sans-serif";
      ctx.fillText("Nombre", 48, 72);
      ctx.textAlign = "right";
      ctx.fillText(clientName, W - 48, 72);
      ctx.textAlign = "left";

      ctx.font = "24px sans-serif";
      ctx.fillStyle = "#444444";
      ctx.fillText("ID", 48, 112);
      ctx.textAlign = "right";
      ctx.fillText(String(c.id || l.clientId || ""), W - 48, 112);
      ctx.textAlign = "left";

      if(logoImg){
        try{
          ctx.save(); ctx.beginPath(); ctx.arc(92, 184, 42, 0, Math.PI*2); ctx.clip();
          ctx.drawImage(logoImg, 50, 142, 84, 84); ctx.restore();
        }catch(_){}
      }
      ctx.fillStyle = "#111111"; ctx.font = "bold 24px sans-serif";
      ctx.fillText(companyName, 152, 176);
      ctx.fillStyle = "#666666"; ctx.font = "20px sans-serif";
      ctx.fillText("Comprobante de crédito", 152, 208);

      if(photoImg){
        try{
          ctx.save(); rrect(ctx, W - 142, 134, 94, 104, 12); ctx.clip();
          ctx.drawImage(photoImg, W - 142, 134, 94, 104); ctx.restore();
          ctx.strokeStyle = "#d4af37"; ctx.lineWidth = 3;
          rrect(ctx, W - 142, 134, 94, 104, 12); ctx.stroke();
        }catch(_){}
      }

      let y = 278;
      ctx.strokeStyle = "#e5e7eb"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(48, y-22); ctx.lineTo(W-48, y-22); ctx.stroke();

      for(const [k, v] of rows){
        ctx.fillStyle = "#555555"; ctx.font = "24px sans-serif"; ctx.textAlign = "left";
        ctx.fillText(k, 48, y + 14);
        ctx.fillStyle = "#111111";
        ctx.font = (k === "Saldo pendiente") ? "bold 25px sans-serif" : "25px sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(v, W - 48, y + 14);
        y += rowH;
      }

      const lastAmount = lp ? (lp.amountText || fmtSafe(lp.amountCents || 0)) : fmtSafe(0);
      if(lp){
        ctx.strokeStyle = "#cbd5e1";
        ctx.beginPath(); ctx.moveTo(48, y+8); ctx.lineTo(W-48, y+8); ctx.stroke();
        y += 46;
        ctx.fillStyle = "#111111"; ctx.font = "23px sans-serif"; ctx.textAlign = "left";
        ctx.fillText("1  |  Fecha del pago", 48, y);
        ctx.textAlign = "right"; ctx.fillText(String(lp.date || ""), W - 48, y);
        y += 40;
        ctx.textAlign = "left"; ctx.fillText("   |  Método de Pago", 48, y);
        ctx.textAlign = "right"; ctx.fillText(String(lp.method || "Efectivo"), W - 48, y);
        y += 28;
      }

      ctx.strokeStyle = "#111111"; ctx.lineWidth = 3;
      ctx.strokeRect(48, y + 16, W - 96, 76);
      ctx.fillStyle = "#111111"; ctx.font = "bold 28px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("Abonado", 72, y + 64);
      ctx.textAlign = "right"; ctx.fillText(lastAmount, W - 72, y + 64);

      const jpgBlob = await new Promise((res, rej) => {
        canvas.toBlob(b => b ? res(b) : rej(new Error("canvas.toBlob falló")), "image/jpeg", 0.90);
      });
      const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const pdfBlob = buildPdfFromJpeg(jpgBytes, W, H);
      const base64Pdf = await blobToBase64(pdfBlob);
      const fileName = `recibo-${l.id || "cliente"}.pdf`;

      const cap = window.Capacitor;
      const Plugins = cap && cap.Plugins ? cap.Plugins : {};

      if(navigator.share && typeof File !== "undefined"){
        const file = new File([pdfBlob], fileName, { type: "application/pdf" });
        try{
          if(!navigator.canShare || navigator.canShare({ files: [file] })){
            await navigator.share({ files: [file], title: fileName });
            return;
          }
        }catch(e){
          if(e && e.name === "AbortError") return;
        }
      }

      if(cap && cap.isNativePlatform && cap.isNativePlatform() && Plugins.Share){
        try{
          await Plugins.Share.share({
            title: fileName,
            text: `Recibo ${clientName} (${l.id || ""})`,
            url: "data:application/pdf;base64," + base64Pdf,
            dialogTitle: "Compartir o guardar PDF"
          });
          return;
        }catch(_){}
      }

      const dataUrl = "data:application/pdf;base64," + base64Pdf;
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      alert("PDF listo (" + fileName + "). Si no se abrió, usa el botón WhatsApp o revisa Descargas.");
    }catch(err){
      alert("Error al generar PDF: " + (err && err.message ? err.message : err));
    }
  };
  window.print = window.printReceiptNow;
})();
