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

export const appRegistry: Record<string, AppDefinition> = {
  files: {
    id: 'files',
    title: 'Files',
    icon: 'folder',
    category: 'system',
    component: Files,
    defaultSize: { w: 940, h: 600 },
    keywords: ['finder', 'explorer', 'folder', 'documents', 'trash'],
  },
  notes: {
    id: 'notes',
    title: 'Notes',
    icon: 'note',
    category: 'productivity',
    component: Notes,
    defaultSize: { w: 900, h: 600 },
    keywords: ['memo', 'markdown', 'sticky', 'write'],
  },
  editor: {
    id: 'editor',
    title: 'Text Editor',
    icon: 'file-text',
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
    category: 'utilities',
    component: Calculator,
    defaultSize: { w: 380, h: 620 },
    keywords: ['math', 'sum', 'convert', 'scientific'],
  },
  terminal: {
    id: 'terminal',
    title: 'Terminal',
    icon: 'terminal',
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
    category: 'system',
    component: TaskManager,
    defaultSize: { w: 680, h: 480 },
    keywords: ['process', 'activity', 'memory', 'close'],
  },
  imageviewer: {
    id: 'imageviewer',
    title: 'Image Viewer',
    icon: 'image',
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
    category: 'internet',
    component: Browser,
    defaultSize: { w: 980, h: 660 },
    keywords: ['web', 'url', 'internet', 'tabs'],
  },
  portfolio: {
    id: 'portfolio',
    title: 'Portfolio',
    icon: 'briefcase',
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
    category: 'games',
    component: Minesweeper,
    defaultSize: { w: 540, h: 560 },
    keywords: ['game', 'puzzle', 'mines'],
  },
  snake: {
    id: 'snake',
    title: 'Snake',
    icon: 'snake',
    category: 'games',
    component: Snake,
    defaultSize: { w: 520, h: 580 },
    keywords: ['game', 'arcade'],
  },
  '2048': {
    id: '2048',
    title: '2048',
    icon: 'grid',
    category: 'games',
    component: Game2048,
    defaultSize: { w: 460, h: 560 },
    keywords: ['game', 'numbers', 'puzzle'],
  },
  codec: {
    id: 'codec',
    title: 'Codec',
    icon: 'code',
    category: 'tools',
    component: Codec,
    defaultSize: { w: 860, h: 560 },
    keywords: ['base64', 'hex', 'url', 'jwt', 'hash', 'sha', 'encode', 'decode'],
  },
  color: {
    id: 'color',
    title: 'Colour',
    icon: 'palette',
    category: 'tools',
    component: Color,
    defaultSize: { w: 720, h: 640 },
    keywords: ['colour', 'contrast', 'wcag', 'palette', 'accent', 'hsl'],
  },
  markdown: {
    id: 'markdown',
    title: 'Markdown',
    icon: 'book',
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
    category: 'tools',
    component: PdfTools,
    defaultSize: { w: 900, h: 620 },
    fileTypes: ['pdf'],
    keywords: ['pdf', 'merge', 'split', 'rotate', 'stamp', 'sign'],
  },
  tictactoe: {
    id: 'tictactoe',
    title: 'Tic-Tac-Toe',
    icon: 'hash',
    category: 'games',
    component: TicTacToe,
    defaultSize: { w: 480, h: 560 },
    keywords: ['game', 'naughts', 'crosses'],
  },
};

export const defaultAppId = 'files';
