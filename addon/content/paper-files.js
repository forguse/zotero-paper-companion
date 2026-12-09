/* SPDX-License-Identifier: MIT — per-paper PDF and Markdown folders. Never deletes files. */
var PCPaperFiles = class {
  constructor(api) { this.api = api; this.locations = {}; this.pending = new Map(); this.changing = new Set(); this.indexWrites = Promise.resolve(); }
  async init() {
    this.indexPath = PathUtils.join(this.api.dir, 'paper-folders.json');
    this.locations = await this.api.readJSON(this.indexPath, {});
  }
  static folderName(title, maxUnits = Infinity) {
    const clean = String(title || '未命名论文').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
    const fit = value => value.slice(0, maxUnits).replace(/[\uD800-\uDBFF]$/, '').replace(/[. ]+$/, '');
    const name = fit(Array.from(clean).slice(0, 100).join(''));
    if (!name) return fit('_未命名论文');
    return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? fit('_' + name) : name;
  }
  static initialNote(paper) { return `# ${String(paper.title || '未命名论文').replace(/[\r\n]+/g, ' ')}\n\n`; }
  paths(record) {
    const dir = record.dir, meta = PathUtils.join(dir, '.paper-companion');
    return { dir, pdf: PathUtils.join(dir, record.pdfName), note: PathUtils.join(dir, '阅读笔记.md'),
      summary: PathUtils.join(dir, '聊天重点.md'), review: PathUtils.join(dir, record.reviewName || '重点省察.md'),
      summaryData: PathUtils.join(meta, 'highlights.json'), reviewData: PathUtils.join(meta, 'review.json'),
      preread: PathUtils.join(dir, '论文预读.md'), prereadData: PathUtils.join(meta, 'preread.json'), prereadProgress: PathUtils.join(meta, 'preread-progress.json'),
      sourceText: PathUtils.join(dir, '论文原文.md'), readingData: PathUtils.join(meta, 'reading-index.json'),
      backups: PathUtils.join(dir, 'backups'), meta };
  }
  ensure(paper) {
    if (!paper?.key || paper.key === 'general') return Promise.reject(new Error('请先打开 PDF。'));
    return this.pending.get(paper.key) || this.track(paper.key, this.resolve(paper));
  }
  track(key, job) {
    this.pending.set(key, job);
    const cleanup = () => { if (this.pending.get(key) === job) this.pending.delete(key); };
    job.then(cleanup, cleanup); return job;
  }
  async resolve(paper) {
    const record = this.locations[paper.key];
    if (record) {
      if (!await IOUtils.exists(record.dir)) throw new Error('本篇资料文件夹不存在，请恢复原位置或在设置中更改保存位置：' + record.dir);
      const owner = await this.api.readJSON(PathUtils.join(record.dir, '.paper-companion', 'identity.json'), null);
      if (owner?.key !== paper.key) throw new Error('资料文件夹标识不匹配，请在设置中选择新的存放位置。');
      return this.paths(record);
    }
    const source = await this.api.pdfSource(paper);
    return this.create(paper, PathUtils.parent(source), source, null);
  }
  async uniqueFolder(paper, parent, sourceName, backups) {
    // A Win32 copy accepts 259 UTF-16 units plus the terminating NUL.
    // Subtract the parent prefix and the separator between folder and child.
    const nameBudget = Zotero.isWin ? 259 - PathUtils.join(parent, '_').length : Infinity;
    // writeText appends .tmp to atomic writes. Leave space for future notes and
    // reading state, and for the actual backup filenames being migrated.
    let longestChild = Math.max(
      '.paper-companion/preread-progress.json.tmp'.length,
      'backups/阅读笔记-外部修改-0000000000000-00000000.md.tmp'.length,
      ('backups/' + paper.key + '-0000000000000.md.tmp').length);
    for (const file of backups) longestChild = Math.max(longestChild, 'backups/'.length + PathUtils.filename(file).length);
    const folderBudget = nameBudget - longestChild;
    // Claim only a new directory. Existing folders and their contents remain untouched.
    for (let i = 0; i < 1000; i++) {
      let suffix = i === 0 ? '' : ` [${paper.key}${i === 1 ? '' : '-' + i}]`;
      if (i && suffix.length >= folderBudget) suffix = String(i);
      if (folderBudget < 1 || suffix.length > folderBudget) {
        throw new Error('Windows 资料路径过长。请在「设置 → 本篇论文的资料文件夹 → 更改存放位置」选择较短的父目录，例如 D:\\PC。');
      }
      const pdfName = nameBudget - sourceName.length > suffix.length ? sourceName : '论文.pdf';
      const titleBudget = Math.min(folderBudget, nameBudget - pdfName.length) - suffix.length;
      const dir = PathUtils.join(parent, PCPaperFiles.folderName(paper.title, titleBudget) + suffix);
      if (await IOUtils.exists(dir)) continue;
      try { await IOUtils.makeDirectory(dir, { ignoreExisting: false, permissions: 0o700 }); return { dir, pdfName }; }
      catch (e) { if (!await IOUtils.exists(dir)) throw e; }
    }
    throw new Error('同名资料文件夹过多，请选择其他位置。');
  }
  async copyIfPresent(source, target) {
    if (source && await IOUtils.exists(source)) { await IOUtils.copy(source, target, { noOverwrite: true }); return true; }
    return false;
  }
  async create(paper, parent, source, previous, copyFrom = source) {
    if (!copyFrom || !await IOUtils.exists(copyFrom)) throw new Error('找不到本地 PDF，请先在 Zotero 下载或定位附件。');
    const legacy = previous || {
      note: PathUtils.join(this.api.notesDir, paper.key + '.md'),
      summary: PathUtils.join(this.api.insights.dir, paper.key + '.md'),
      summaryData: PathUtils.join(this.api.insights.dir, paper.key + '.json'),
      review: PathUtils.join(this.api.insights.dir, paper.key + '.review.md'),
      reviewData: PathUtils.join(this.api.insights.dir, paper.key + '.review.json'),
      backups: PathUtils.join(this.api.notesDir, 'backups')
    };
    const children = await IOUtils.exists(legacy.backups) ? await IOUtils.getChildren(legacy.backups) : [];
    const backups = children.filter(file => {
      const name = PathUtils.filename(file);
      return name.endsWith('.md') && (previous || name.startsWith(paper.key + '-'));
    });
    const { dir, pdfName } = await this.uniqueFolder(paper, parent, PathUtils.filename(source), backups);
    const record = { dir, pdfName, source, reviewName: '重点再整理.md' }, paths = this.paths(record);
    try { await IOUtils.copy(copyFrom, paths.pdf, { noOverwrite: true }); }
    catch (error) {
      // Undo only our new, still-empty directory. Keep partial copies and any
      // files added concurrently, and report the original copy error.
      try { if (!(await IOUtils.getChildren(dir)).length) await IOUtils.remove(dir, { recursive: false }); }
      catch (_) {}
      throw error;
    }
    await IOUtils.makeDirectory(paths.meta, { permissions: 0o700 });
    for (const kind of ['note', 'summary', 'summaryData', 'review', 'reviewData', 'sourceText', 'readingData', 'preread', 'prereadData', 'prereadProgress']) await this.copyIfPresent(legacy[kind], paths[kind]);
    if (!await IOUtils.exists(paths.note)) await this.api.writeText(paths.note, PCPaperFiles.initialNote(paper));
    if (!await IOUtils.exists(paths.summary)) await this.api.writeText(paths.summary, this.api.insights.document(paper, await this.api.readJSON(paths.summaryData, { entries: [] })));
    if (!await IOUtils.exists(paths.review)) {
      const review = await this.api.readJSON(paths.reviewData, null);
      await this.api.writeText(paths.review, review?.text || `# ${paper.title} · 重点再整理\n\n先更新聊天重点，再点击「更新重点再整理」。\n`);
    }
    await IOUtils.makeDirectory(paths.backups, { permissions: 0o700 });
    for (const file of backups) await IOUtils.copy(file, PathUtils.join(paths.backups, PathUtils.filename(file)), { noOverwrite: true });
    await this.api.writeJSON(PathUtils.join(paths.meta, 'identity.json'), { key: paper.key, source, version: 1 });
    // Commit the new location only after every copy succeeded. Old files remain available.
    const writeIndex = this.indexWrites.then(async () => {
      const updated = { ...this.locations, [paper.key]: record };
      await this.api.writeJSON(this.indexPath, updated); this.locations = updated;
    });
    this.indexWrites = writeIndex.catch(() => {}); await writeIndex;
    return paths;
  }
  async relocate(paper, parent) {
    const move = async () => {
      // A failed first creation can be retried at the chosen location. A saved
      // but missing folder must never silently fall back to stale legacy notes.
      const existing = this.locations[paper.key];
      const previous = existing ? await this.resolve(paper) : null;
      const normalized = path => { const value = String(path).replace(/[\\/]+$/g, ''); return Zotero.isWin ? value.toLowerCase() : value; };
      if (previous && normalized(PathUtils.parent(previous.dir)) === normalized(parent)) return previous;
      if (previous && await IOUtils.exists(previous.pdf)) {
        return this.create(paper, parent, existing.source || previous.pdf, previous, previous.pdf);
      }
      return this.create(paper, parent, await this.api.pdfSource(paper), previous);
    };
    const pending = this.pending.get(paper.key);
    return this.track(paper.key, pending ? pending.then(move, move) : move());
  }
};
if (typeof module === 'object' && module.exports) module.exports = PCPaperFiles;
