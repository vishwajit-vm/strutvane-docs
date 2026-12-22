// Vercel Routing Middleware: guards everything under /internal/ with a password and serves the
// private architecture docs from a private repo. The logic and its reasons are in
// scripts/private-docs.mjs; this file only wires it to Vercel. GitHub Pages ignores this file, so
// /internal/ simply doesn't exist on the Pages mirror.
import { handlePrivateRequest } from './scripts/private-docs.mjs'

export const config = { matcher: ['/internal', '/internal/:path*'] }

/** @param {Request} request */
export default function middleware(request) {
  return handlePrivateRequest(request)
}
