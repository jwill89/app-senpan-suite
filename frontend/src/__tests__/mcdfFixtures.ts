/**
 * The MCDF library's shapes as the server answers them, for the specs: a connected
 * library with one folder holding one MCDF and one upload link, and an upload link's
 * public page. Each takes the fields a spec changes.
 */
import type {
  McdfFile,
  McdfFolder,
  McdfLibrary,
  McdfUploadLink,
  OneDriveStatus,
  PublicMcdfLink,
} from '@/api/client'

const MiB = 1024 * 1024

export function oneDriveStatus(over: Partial<OneDriveStatus> = {}): OneDriveStatus {
  return {
    configured: true,
    sealKey: true,
    connected: true,
    connectedAt: '2026-12-01T18:00:00Z',
    connectedBy: 'yao',
    fullAccess: false,
    checkedAt: '2026-12-08T04:00:00Z',
    freeBytes: 900 * 1024 * MiB,
    error: '',
    canConnect: true,
    ...over,
  }
}

export function mcdfFile(over: Partial<McdfFile> = {}): McdfFile {
  return {
    id: 11,
    folderId: 1,
    name: 'Tara Summer',
    mcdfBytes: 300 * MiB,
    screenshotBytes: 2 * MiB,
    hasScreenshot: true,
    hasThumbnail: true,
    comment: 'For the summer set.',
    linkId: 21,
    via: 'Tara',
    uploadedAt: '2026-12-07T20:15:00Z',
    ...over,
  }
}

export function mcdfLink(over: Partial<McdfUploadLink> = {}): McdfUploadLink {
  return {
    id: 21,
    folderId: 1,
    label: 'Tara',
    link: 'https://apps.senpan.cafe/u/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG',
    uploadsOpen: true,
    createdAt: '2026-12-01T18:05:00Z',
    lastUsedAt: '2026-12-07T20:00:00Z',
    files: 1,
    ...over,
  }
}

export function mcdfFolder(over: Partial<McdfFolder> = {}): McdfFolder {
  return {
    id: 1,
    name: 'Glamours',
    shareLink: 'https://1drv.ms/f/s!example',
    shareMissing: false,
    bytes: 302 * MiB,
    createdAt: '2026-12-01T18:00:00Z',
    files: [mcdfFile()],
    links: [mcdfLink()],
    ...over,
  }
}

export function mcdfLibrary(over: Partial<McdfLibrary> = {}): McdfLibrary {
  return {
    oneDrive: oneDriveStatus(),
    usedBytes: 302 * MiB,
    limitBytes: 20 * 1024 * MiB,
    folders: [mcdfFolder()],
    ...over,
  }
}

export function publicMcdfLink(over: Partial<PublicMcdfLink> = {}): PublicMcdfLink {
  return {
    id: 21,
    folderName: 'Glamours',
    label: 'Tara',
    uploadsOpen: true,
    available: true,
    maxMcdfBytes: 2 * 1024 * MiB,
    maxScreenshotBytes: 32 * MiB,
    maxComment: 2000,
    pieceBytes: 30 * MiB,
    ...over,
  }
}
