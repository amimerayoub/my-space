import { lazy } from 'react';
import type { AppDefinition } from '@/types';

/* ---------------------------------------------------------------------------
   Every app is a lazily loaded module with a default export of type
   ComponentType<AppProps>. Adding an app = add a file + one entry here.
   The window manager never needs to change.
   ------------------------------------------------------------------------- */

const Files = lazy(() => import('./files/FilesApp'));
const Notes = lazy(() => import('./notes/NotesApp'));
const Calculator = lazy(() => import('./calculator/CalculatorApp'));
const Terminal = lazy(() => import('./terminal/TerminalApp'));
const Settings = lazy(() => import('./settings/SettingsApp'));
const GetStarted = lazy(() => import('./getstarted/GetStartedApp'));
const Editor = lazy(() => import('./editor/EditorApp'));
const Viewer = lazy(() => import('./viewer/ViewerApp'));
const Browser = lazy(() => import('./browser/BrowserApp'));
const Portfolio = lazy(() => import('./portfolio/PortfolioApp'));
const TaskManager = lazy(() => import('./taskmanager/TaskManagerApp'));
const Minesweeper = lazy(() => import('./games/MinesweeperApp'));
const Snake = lazy(() => import('./games/SnakeApp'));
const Game2048 = lazy(() => import('./games/Game2048App'));
const TicTacToe = lazy(() => import('./games/TicTacToeApp'));
const Codec = lazy(() => import('./codec/CodecApp'));
const Color = lazy(() => import('./color/ColorApp'));
const Markdown = lazy(() => import('./markdown/MarkdownApp'));
const Paint = lazy(() => import('./paint/PaintApp'));
const PdfTools = lazy(() => import('./pdftools/PdfToolsApp'));
const PdfStudio = lazy(() => import('./pdf-studio/PdfStudioApp'));
const EmuStudio = lazy(() => import('./emustudio/EmuStudioApp'));
const PageTools = lazy(() => import('./page-tools/PageToolsApp'));
const PdfConvert = lazy(() => import('./pdf-convert/PdfConvertApp'));
const PdfLab = lazy(() => import('./pdf-lab/PdfLabApp'));
const ImageSuiteHub = lazy(() => import('./imagesuite/HubApp'));
const ConvertLab = lazy(() => import('../image/convert/ConvertLabApp'));
const PhotoStudio = lazy(() => import('../image/photo/PhotoStudioApp'));
const ImageLab = lazy(() => import('../image/lab/ImageLabApp'));
const FrameStudio = lazy(() => import('../image/frame/FrameStudioApp'));
const TypeStudio = lazy(() => import('../image/type/TypeStudioApp'));

export const appRegistry: Record<string, AppDefinition> = {
  files: {
    id: 'files',
    title: 'Files',
    icon: 'folder',
    iconId: 'files',
    category: 'system',
    component: Files,
    defaultSize: { w: 940, h: 600 },
    keywords: ['finder', 'explorer', 'folder', 'documents', 'trash'],
  },
  notes: {
    id: 'notes',
    title: 'Notes',
    icon: 'note',
    iconId: 'notes',
    category: 'productivity',
    component: Notes,
    defaultSize: { w: 900, h: 600 },
    keywords: ['memo', 'markdown', 'sticky', 'write'],
  },
  editor: {
    id: 'editor',
    title: 'Text Editor',
    icon: 'file-text',
    iconId: 'text-editor',
    category: 'productivity',
    component: Editor,
    defaultSize: { w: 840, h: 600 },
    fileTypes: ['txt', 'md', 'json', 'js', 'ts', 'tsx', 'jsx', 'css', 'html', 'csv', 'log', 'svg', '*'],
    keywords: ['code', 'write', 'text', 'markdown'],
  },
  calculator: {
    id: 'calculator',
    title: 'Calculator',
    icon: 'calculator',
    iconId: 'calculator',
    category: 'utilities',
    component: Calculator,
    defaultSize: { w: 380, h: 620 },
    keywords: ['math', 'sum', 'convert', 'scientific'],
  },
  terminal: {
    id: 'terminal',
    title: 'Terminal',
    icon: 'terminal',
    iconId: 'terminal',
    category: 'system',
    component: Terminal,
    defaultSize: { w: 720, h: 460 },
    keywords: ['shell', 'command', 'console', 'cli'],
    shortcuts: ['ctrl+alt+t'],
  },
  settings: {
    id: 'settings',
    title: 'Settings',
    icon: 'settings',
    iconId: 'settings',
    category: 'system',
    component: Settings,
    defaultSize: { w: 900, h: 640 },
    singleton: true,
    keywords: ['preferences', 'theme', 'wallpaper', 'language', 'storage', 'privacy'],
  },
  getstarted: {
    id: 'getstarted',
    title: 'Get Started',
    icon: 'sparkles',
    iconId: 'get-started',
    category: 'system',
    component: GetStarted,
    defaultSize: { w: 880, h: 620 },
    singleton: true,
    keywords: ['welcome', 'tour', 'help', 'first run'],
  },
  taskmanager: {
    id: 'taskmanager',
    title: 'Task Manager',
    icon: 'monitor',
    iconId: 'terminal',
    category: 'system',
    component: TaskManager,
    defaultSize: { w: 680, h: 480 },
    keywords: ['process', 'activity', 'memory', 'close'],
  },
  imageviewer: {
    id: 'imageviewer',
    title: 'Image Viewer',
    icon: 'image',
    iconId: 'image-viewer',
    category: 'media',
    component: Viewer,
    defaultSize: { w: 780, h: 560 },
    fileTypes: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg'],
    keywords: ['photo', 'picture', 'zoom'],
  },
  pdfviewer: {
    id: 'pdfviewer',
    title: 'PDF Viewer',
    icon: 'book',
    iconId: 'pdf-editor',
    category: 'media',
    component: Viewer,
    defaultSize: { w: 860, h: 660 },
    fileTypes: ['pdf'],
    keywords: ['document', 'read'],
  },
  mediaplayer: {
    id: 'mediaplayer',
    title: 'Media Player',
    icon: 'play',
    iconId: 'media-player',
    category: 'media',
    component: Viewer,
    defaultSize: { w: 720, h: 500 },
    fileTypes: ['mp3', 'wav', 'ogg', 'mp4', 'webm', 'm4a'],
    keywords: ['music', 'audio', 'video'],
  },
  browser: {
    id: 'browser',
    title: 'Browser',
    icon: 'browser',
    iconId: 'browser',
    category: 'internet',
    component: Browser,
    defaultSize: { w: 980, h: 660 },
    keywords: ['web', 'url', 'internet', 'tabs'],
  },
  portfolio: {
    id: 'portfolio',
    title: 'Portfolio',
    icon: 'briefcase',
    iconId: 'portfolio',
    category: 'internet',
    component: Portfolio,
    defaultSize: { w: 980, h: 680 },
    singleton: true,
    keywords: ['amimer', 'creator', 'about', 'work'],
  },
  minesweeper: {
    id: 'minesweeper',
    title: 'Minesweeper',
    icon: 'mine',
    iconId: 'game-minesweeper',
    category: 'games',
    component: Minesweeper,
    defaultSize: { w: 540, h: 560 },
    keywords: ['game', 'puzzle', 'mines'],
  },
  snake: {
    id: 'snake',
    title: 'Snake',
    icon: 'snake',
    iconId: 'game-snake',
    category: 'games',
    component: Snake,
    defaultSize: { w: 520, h: 580 },
    keywords: ['game', 'arcade'],
  },
  '2048': {
    id: '2048',
    title: '2048',
    icon: 'grid',
    iconId: 'game-2048',
    category: 'games',
    component: Game2048,
    defaultSize: { w: 460, h: 560 },
    keywords: ['game', 'numbers', 'puzzle'],
  },
  codec: {
    id: 'codec',
    title: 'Codec',
    icon: 'code',
    iconId: 'cyberchef',
    category: 'tools',
    component: Codec,
    defaultSize: { w: 860, h: 560 },
    keywords: ['base64', 'hex', 'url', 'jwt', 'hash', 'sha', 'encode', 'decode'],
  },
  color: {
    id: 'color',
    title: 'Colour',
    icon: 'palette',
    iconId: 'paint',
    category: 'tools',
    component: Color,
    defaultSize: { w: 720, h: 640 },
    keywords: ['colour', 'contrast', 'wcag', 'palette', 'accent', 'hsl'],
  },
  markdown: {
    id: 'markdown',
    title: 'Markdown',
    icon: 'book',
    iconId: 'text-editor',
    category: 'productivity',
    component: Markdown,
    defaultSize: { w: 900, h: 620 },
    fileTypes: ['md', 'markdown'],
    keywords: ['md', 'preview', 'write', 'notes'],
  },
  paint: {
    id: 'paint',
    title: 'Image editor',
    icon: 'brush',
    iconId: 'image-editor',
    category: 'media',
    component: Paint,
    defaultSize: { w: 1000, h: 700 },
    fileTypes: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'],
    keywords: ['image', 'draw', 'canvas', 'photo', 'edit'],
  },
  pdftools: {
    id: 'pdftools',
    title: 'PDF tools',
    icon: 'book',
    iconId: 'pdf-editor',
    category: 'tools',
    component: PdfTools,
    defaultSize: { w: 900, h: 620 },
    fileTypes: ['pdf'],
    keywords: ['pdf', 'merge', 'split', 'rotate', 'stamp', 'sign'],
  },
  'emu-studio': {
    id: 'emu-studio',
    title: 'emu Studio',
    description: 'Design posters, presentations, PDFs and social posts from scratch - entirely offline.',
    icon: 'palette',
    // dedicated emu-studio artwork is pending the icon pipeline; borrow the
    // paint tile so the registry-coverage contract holds meanwhile
    iconId: 'paint',
    category: 'productivity',
    component: EmuStudio,
    defaultSize: { w: 1200, h: 760 },
    fileTypes: ['emustudio'],
    keywords: ['design', 'poster', 'flyer', 'presentation', 'slides', 'resume', 'certificate', 'invitation', 'logo', 'banner', 'card', 'pdf design', 'social post', 'studio'],
  },
  'pdf-studio': {
    id: 'pdf-studio',
    title: 'PDF Studio',
    description: 'Read, annotate, sign and redact one document.',
    icon: 'book',
    iconId: 'pdf-studio',
    category: 'productivity',
    component: PdfStudio,
    defaultSize: { w: 1080, h: 720 },
    collection: 'pdf-suite',
    fileTypes: ['pdf'],
    keywords: ['pdf', 'viewer', 'sign', 'redact', 'compare', 'annotate'],
  },
  'page-tools': {
    id: 'page-tools',
    title: 'Page Tools',
    description: 'Merge, split, reorder, watermark and impose pages.',
    icon: 'layers',
    iconId: 'page-tools',
    category: 'tools',
    component: PageTools,
    defaultSize: { w: 1080, h: 720 },
    collection: 'pdf-suite',
    fileTypes: ['pdf'],
    keywords: ['pdf', 'merge', 'split', 'pages', 'rotate', 'watermark', 'booklet'],
  },
  'pdf-convert': {
    id: 'pdf-convert',
    title: 'PDF Convert',
    description: 'To and from PDF: images, text, HTML, Markdown.',
    icon: 'refresh',
    iconId: 'pdf-convert',
    category: 'tools',
    component: PdfConvert,
    defaultSize: { w: 1080, h: 720 },
    collection: 'pdf-suite',
    fileTypes: ['pdf'],
    keywords: ['pdf', 'convert', 'jpg', 'png', 'text', 'html', 'markdown', 'compress'],
  },
  'pdf-lab': {
    id: 'pdf-lab',
    title: 'PDF Lab',
    description: 'Inspect structure, clean metadata, manage passwords.',
    icon: 'sliders',
    iconId: 'pdf-lab',
    category: 'tools',
    component: PdfLab,
    defaultSize: { w: 1080, h: 720 },
    collection: 'pdf-suite',
    keywords: ['pdf', 'metadata', 'unlock', 'protect', 'password', 'inspect'],
  },
  tictactoe: {
    id: 'tictactoe',
    title: 'Tic-Tac-Toe',
    icon: 'hash',
    iconId: 'game-tictactoe',
    category: 'games',
    component: TicTacToe,
    defaultSize: { w: 480, h: 560 },
    keywords: ['game', 'naughts', 'crosses'],
  },

  /* ------------------------------ Image Suite -----------------------------
     Four lazy placeholders for the suite specified in emu-image-suite-prompt.md.
     They share one dynamic import, so opening one app costs one small chunk;
     nothing here pulls real app code into the shell bundle. ----------------- */
  'photo-studio': {
    id: 'photo-studio',
    title: 'Photo Studio',
    icon: 'image',
    iconId: 'photo-studio',
    category: 'media',
    component: PhotoStudio,
    load: () => import('../image/photo/PhotoStudioApp'),
    collection: 'image-suite',
    singleton: true,
    isNew: true,
    description: 'Edit, enhance and filter photos with 39 on-device tools.',
    defaultSize: { w: 1120, h: 720 },
    fileTypes: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'],
    keywords: ['photo', 'edit', 'crop', 'rotate', 'filter', 'retouch', 'hdr', 'brightness', 'heal', 'background'],
  },
  'convert-lab': {
    id: 'convert-lab',
    title: 'Convert Lab',
    icon: 'layers',
    iconId: 'convert-lab',
    category: 'tools',
    component: ConvertLab,
    load: () => import('../image/convert/ConvertLabApp'),
    collection: 'image-suite',
    singleton: true,
    isNew: true,
    description: 'Convert formats, compress, batch resize, favicons, PDF.',
    defaultSize: { w: 1040, h: 680 },
    keywords: ['convert', 'compress', 'resize', 'batch', 'webp', 'avif', 'ico', 'favicon', 'heic', 'jpg', 'png', 'pdf', 'gif', 'base64'],
  },
  'type-studio': {
    id: 'type-studio',
    title: 'Type Studio',
    icon: 'monitor',
    iconId: 'type-studio',
    category: 'media',
    component: TypeStudio,
    load: () => import('../image/type/TypeStudioApp'),
    collection: 'image-suite',
    singleton: true,
    isNew: true,
    description: 'Design text over images: fonts, templates, full layer control.',
    defaultSize: { w: 1180, h: 720 },
    keywords: ['text', 'font', 'quote', 'poster', 'banner', 'story', 'typography', 'design', 'template', 'watermark', 'neon', 'youtube'],
  },
  'frame-studio': {
    id: 'frame-studio',
    title: 'Frame Studio',
    icon: 'monitor',
    iconId: 'frame-studio',
    category: 'media',
    component: FrameStudio,
    load: () => import('../image/frame/FrameStudioApp'),
    collection: 'image-suite',
    singleton: true,
    isNew: true,
    description: 'Screenshot frames, device mockups, social cards.',
    defaultSize: { w: 940, h: 660 },
    keywords: ['screenshot', 'mockup', 'frame', 'device', 'shadow', 'wallpaper', 'og', 'thumbnail', 'instagram', 'banner', 'watermark', 'collage'],
  },
  'image-lab': {
    id: 'image-lab',
    title: 'Image Lab',
    icon: 'palette',
    iconId: 'image-lab',
    category: 'tools',
    component: ImageLab,
    load: () => import('../image/lab/ImageLabApp'),
    collection: 'image-suite',
    singleton: true,
    isNew: true,
    description: 'Inspect images: EXIF, histograms, palettes, contrast.',
    defaultSize: { w: 900, h: 620 },
    keywords: ['info', 'exif', 'metadata', 'histogram', 'palette', 'dominant color', 'contrast', 'wcag', 'diff', 'duplicate', 'format'],
  },
  'image-hub': {
    id: 'image-hub',
    title: 'Image Suite',
    icon: 'folder',
    iconId: 'photo-studio',
    category: 'media',
    component: ImageSuiteHub,
    defaultSize: { w: 720, h: 620 },
    singleton: true,
    hidden: true, // reached from the collection UI, not the app list
  },
};

export const defaultAppId = 'files';
