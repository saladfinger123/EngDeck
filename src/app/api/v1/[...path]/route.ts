import { NextResponse } from "next/server";

const notFound = () =>
  NextResponse.json({ error: { code: "not_found", message: "Unknown API endpoint" } }, { status: 404 });

export const GET = notFound;
export const POST = notFound;
export const PATCH = notFound;
export const PUT = notFound;
export const DELETE = notFound;
