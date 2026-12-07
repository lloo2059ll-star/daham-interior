/* The meeting catalog is loaded only for an authenticated ERP employee. */
window.DahamMaterialMeeting = (() => {
  'use strict';
  const revision = '5fe8afb903b2ff0ed9b50c6af2ec1875261922f58ea16402f02bd55e016b3d92';
  const parts = 46;
  let catalogPromise;

  async function fetchCatalog(client) {
    const bytes = [];
    for (let offset = 0; offset < parts; offset += 4) {
      const {data, error} = await client.from('material_meeting_catalog')
        .select('part,payload').eq('revision', revision)
        .gte('part', offset).lt('part', offset + 4).order('part');
      if (error) throw error;
      if (!data || data.length !== Math.min(4, parts - offset)) throw Error('카탈로그를 읽을 수 없습니다.');
      for (const chunk of data) {
        if (chunk.part !== bytes.length) throw Error('자재 데이터가 누락되었습니다.');
        bytes.push(Uint8Array.from(atob(chunk.payload), c => c.charCodeAt(0)));
      }
    }
    const stream = new Blob(bytes).stream().pipeThrough(new DecompressionStream('gzip'));
    const file = await new Response(stream).arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
    if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== revision) {
      throw Error('자재 데이터 확인에 실패했습니다.');
    }
    return new TextDecoder().decode(file);
  }

  // Executed inside the catalog document, where rows and lookup belong to the meeting editor.
  function installMeetingExport() {
    document.getElementById('site').readOnly = true;
    document.getElementById('save').hidden = true;
    window.getMaterialSelections = async function () {
      const cards = Array.from(document.querySelectorAll('#list article img'));
      return Promise.all(rows.map(async (raw, index) => {
        const product = lookup.get(raw.code);
        const room = [raw.room, raw.face, raw.spot].filter(Boolean).join(' / ');
        const title = [product.brand, product.line, product.name].filter(Boolean).join(' ');
        const detail = raw.entry ? entryDetail(raw.entry) : [
          product.sku || (!product.kind && !product.floor ? product.code : ''),
          product.size, product.detail, product.note
        ].filter(Boolean).filter((value,i,a) => a.indexOf(value) === i).join(' · ');
        const row = {...raw};
        delete row.thumb;
        const image = cards[index];
        let thumbnail = '';
        if (image && image.src.startsWith('data:image/')) {
          try {
            await image.decode();
            const c = document.createElement('canvas');
            const ratio = Math.min(1, 144 / Math.max(image.naturalWidth, image.naturalHeight));
            c.width = Math.max(1, Math.round(image.naturalWidth * ratio));
            c.height = Math.max(1, Math.round(image.naturalHeight * ratio));
            c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
            thumbnail = raw.entry && raw.thumb && raw.thumb.length < 16000 ? raw.thumb : c.toDataURL('image/jpeg', .72);
          } catch (_) { /* Selected product text still prints if its image cannot be decoded. */ }
        }
        return {row, room, title, detail, thumbnail};
      }));
    };
  }

  function bind({getModel, getClient, changed, toast}) {
    const open = document.getElementById('material-meeting-open');
    const dialog = document.getElementById('material-meeting-dialog');
    const apply = document.getElementById('material-meeting-apply');
    const cancel = document.getElementById('material-meeting-cancel');
    const status = document.getElementById('material-meeting-status');
    let frame, model, generation = 0;
    function close() {
      generation++;
      dialog.close();
      if (frame) frame.remove();
      frame = null;
      model = null;
    }
    open.onclick = async () => {
      model = getModel();
      if (!model) { toast('현장을 먼저 선택해 주세요.'); return; }
      const request = ++generation;
      dialog.showModal();
      apply.disabled = true;
      status.textContent = '자재 카탈로그를 불러오는 중입니다.';
      try {
        if (!catalogPromise) catalogPromise = fetchCatalog(getClient()).catch(error => {
          catalogPromise = null;
          throw error;
        });
        const html = await catalogPromise;
        if (generation !== request) return;
        const initial = {mode:'wall',site:model.site.name || '',rows:(model.meetingSelections || []).map(item => ({
          ...item.row, ...(item.row.entry && item.thumbnail ? {thumb:item.thumbnail} : {})
        }))};
        const data = JSON.stringify(initial).replace(/</g,'\\u003c');
        frame = document.createElement('iframe');
        frame.title = '현장 자재미팅';
        frame.onload = () => {
          if (generation !== request || !frame.contentWindow.getMaterialSelections) return;
          apply.disabled = false;
          status.textContent = initial.site;
        };
        frame.srcdoc = html.replace(/(<script type="application\/json" id="initial">)[\s\S]*?(<\/script>)/,
          (_,head,end) => head + data + end)
          .replace('</html>', () => '<script>(' + installMeetingExport.toString() + ')();<\/script></html>');
        dialog.append(frame);
      } catch (error) {
        if (generation === request) status.textContent = '카탈로그를 열 수 없습니다. 로그인 상태와 연결을 확인한 뒤 다시 열어 주세요.';
      }
    };
    apply.onclick = async () => {
      const request = generation;
      if (!frame || !model || model !== getModel()) return;
      apply.disabled = true;
      try {
        const selections = await frame.contentWindow.getMaterialSelections();
        if (generation !== request || model !== getModel()) return;
        model.meetingSelections = selections;
        changed(); close();
        toast('자재 '+selections.length+'건을 반영했습니다. 시방서 저장을 눌러 주세요.');
      } catch (_) {
        if (generation === request) { apply.disabled = false; status.textContent = '선정 내용을 읽지 못했습니다. 다시 반영해 주세요.'; }
      }
    };
    cancel.onclick = close;
    dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  }

  function render(items, escape) {
    return (items || []).map(item => {
      const img = /^data:image\/jpeg;base64,[a-z\d+/=]+$/i.test(item.thumbnail || '') ?
        '<img alt="" src="'+item.thumbnail+'">' : '';
      const meta = [item.room,item.row.state].filter(Boolean).join(' · ');
      return '<div class="doc-material-card meeting-selection">'+img+'<div><small>'+escape(meta)+'</small><strong>'+
        escape(item.title)+'</strong><span>'+escape(item.detail)+'</span>'+
        (item.row.memo ? '<span>'+escape(item.row.memo)+'</span>' : '')+'</div></div>';
    }).join('');
  }
  return {bind, render};
})();
