// @ts-nocheck — large legacy handler; pg-backed client mirrors Supabase JS surface
import type { Pool } from "pg";
import { createPgSupabaseClient } from "./supabaseCompat.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface SendOTPRequest {
  name: string;
  mobile: string;
  preferred_assembly?: string;
}

interface VerifyOTPRequest {
  mobile: string;
  otp: string;
}

interface AdminSubmissionsRequest {
  userId: string;
  password: string;
  assembly?: string;
}

interface AdminUploadLocationsRequest {
  userId: string;
  password: string;
  clearExisting?: boolean;
  rows: {
    state: string;
    district: string;
    assembly: string;
    halka: string;
    village: string;
    booth_number?: string;
  }[];
}

interface AdminUploadVotersRequest {
  userId: string;
  password: string;
  rows: Array<{
    e_first_name?: string;
    e_middle_name?: string;
    sex?: string;
    age?: number | null;
    vcardid?: string;
    house_no?: string;
    part_no?: string;
    srno?: string;
    boothid?: string;
    familyid?: string;
    full_name?: string;
    e_assemblyname?: string;
  }>;
}

interface OCRExtractRequest {
  userId: string;
  password: string;
  imageUrl: string;
  imageBase64?: string;
  docType?: string;
}

interface CreateSubmissionRequest {
  userId: string;
  sakhi_name: string;
  sakhi_mobile: string;
  father_name: string;
  husband_name: string;
  state: string;
  district: string;
  assembly: string;
  halka: string;
  village: string;
  booth_number?: string;
  aadhaar_front_url?: string | null;
  aadhaar_back_url?: string | null;
  voter_id_url?: string | null;
  live_photo_url?: string | null;
  ocr_data?: unknown;
  /** 12-digit Aadhaar — validated server-side */
  aadhaar_number?: string | null;
}

interface SoftDeleteSubmissionRequest {
  userId: string;
  password?: string;
  submissionId: string;
}

interface UpdateSubmissionRequest {
  userId: string;
  password?: string;
  submissionId: string;
  sakhi_name?: string;
  sakhi_mobile?: string;
  father_name?: string;
  husband_name?: string;
  state?: string;
  district?: string;
  assembly?: string;
  halka?: string;
  village?: string;
  booth_number?: string;
  status?: string;
}

interface LookupVoterRequest {
  epic: string;
  assembly?: string;
}

interface UserSubmissionsRequest {
  userId: string;
}

interface LocationCountRequest {
  state: string;
  district: string;
  assembly: string;
  halka: string;
  village: string;
}

interface AdminCreateUserRequest {
  userId: string;
  password: string;
  name: string;
  mobile: string;
  preferred_assembly: string;
  profile_data?: Record<string, unknown>;
}

interface AdminUploadUsersRequest {
  userId: string;
  password: string;
  users: Array<{
    name: string;
    mobile: string;
    preferred_assembly: string;
    profile_data?: Record<string, unknown>;
  }>;
}

interface AdminListInchargesRequest {
  userId: string;
  password: string;
  search?: string;
}

interface AdminDeleteUserRequest {
  userId: string;
  password: string;
  targetUserId: string;
}

interface AdminBulkDeleteInchargesRequest {
  userId: string;
  password: string;
}

function validateIndianMobile10Edge(digits: string): string | null {
  const d = digits.replace(/\D/g, "");
  if (d.length !== 10) return "Mobile number must be exactly 10 digits.";
  if (!/^[6-9]\d{9}$/.test(d)) return "Mobile must start with 6, 7, 8, or 9.";
  if (/^(\d)\1{9}$/.test(d)) return "Invalid mobile number.";
  const banned = new Set(["1234567890", "9876543210", "0123456789", "9988776655", "9090909090", "9898989898"]);
  if (banned.has(d)) return "Invalid mobile number.";
  const roll = "012345678901234567890";
  if (roll.includes(d) || "98765432109876543210".includes(d)) return "Invalid mobile number.";
  return null;
}

function validateAadhaar12Edge(digits: string): string | null {
  const d = digits.replace(/\D/g, "");
  if (d.length !== 12) return "Aadhaar must be exactly 12 digits.";
  if (!/^\d{12}$/.test(d)) return "Invalid Aadhaar.";
  if (/^(\d)\1{11}$/.test(d)) return "Invalid Aadhaar.";
  const long = "012345678901234567890123456789012345678901234567890";
  if (long.includes(d)) return "Invalid Aadhaar.";
  return null;
}

const encoder = new TextEncoder();

function toBase64Url(input: string | Uint8Array) {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToArrayBuffer(pem: string) {
  const cleaned = pem
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function createGoogleAccessToken(serviceAccountKeyJson: string) {
  const key = JSON.parse(serviceAccountKeyJson);
  const now = Math.floor(Date.now() / 1000);

  const header = toBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = toBase64Url(
    JSON.stringify({
      iss: key.client_email,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      aud: key.token_uri,
      exp: now + 3600,
      iat: now,
    })
  );

  const unsignedToken = `${header}.${payload}`;
  const privateKeyBuffer = pemToArrayBuffer(key.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyBuffer,
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256",
    },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    encoder.encode(unsignedToken)
  );
  const signedJwt = `${unsignedToken}.${toBase64Url(new Uint8Array(signature))}`;

  const tokenResponse = await fetch(key.token_uri, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signedJwt,
    }),
  });

  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenData?.access_token) {
    throw new Error(tokenData?.error_description || tokenData?.error || "Failed to get Google access token");
  }

  return tokenData.access_token as string;
}

async function fetchImageAsBase64(imageUrl: string) {
  const imageResponse = await fetch(imageUrl);
  if (!imageResponse.ok) {
    throw new Error(`Image fetch failed with status ${imageResponse.status}`);
  }
  const bytes = new Uint8Array(await imageResponse.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function handleAuthRequest(req: Request, pool: Pool): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 200,
      headers: corsHeaders,
    });
  }

  try {
    const supabase = createPgSupabaseClient(pool);

    const url = new URL(req.url);
    const action = url.searchParams.get("action");

    if (action === "send-otp") {
      const { name, mobile, preferred_assembly }: SendOTPRequest = await req.json();

      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      const otpCreatedAt = new Date().toISOString();

      const { data: existingUser } = await supabase
        .from("users")
        .select("id")
        .eq("mobile", mobile)
        .maybeSingle();

      if (existingUser) {
        await supabase
          .from("users")
          .update({ otp, otp_created_at: otpCreatedAt, is_verified: false, preferred_assembly: preferred_assembly ?? null })
          .eq("mobile", mobile);
      } else {
        await supabase
          .from("users")
          .insert({
            name,
            mobile,
            otp,
            otp_created_at: otpCreatedAt,
            is_verified: false,
            preferred_assembly: preferred_assembly ?? null,
          });
      }

      return new Response(
        JSON.stringify({ success: true, otp, message: "OTP sent successfully" }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "send-otp-login") {
      const { mobile }: { mobile: string } = await req.json();
      if (!mobile) {
        return new Response(
          JSON.stringify({ success: false, message: "Mobile is required" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const { data: existingUser } = await supabase
        .from("users")
        .select("id")
        .eq("mobile", mobile)
        .maybeSingle();

      if (!existingUser) {
        return new Response(
          JSON.stringify({ success: false, message: "Mobile not registered" }),
          {
            status: 404,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      const otpCreatedAt = new Date().toISOString();

      await supabase
        .from("users")
        .update({ otp, otp_created_at: otpCreatedAt, is_verified: false })
        .eq("mobile", mobile);

      return new Response(
        JSON.stringify({ success: true, otp, message: "OTP sent successfully" }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "verify-otp") {
      const { mobile, otp }: VerifyOTPRequest = await req.json();

      const { data: user } = await supabase
        .from("users")
        .select("*")
        .eq("mobile", mobile)
        .maybeSingle();

      if (!user) {
        return new Response(
          JSON.stringify({ success: false, message: "User not found" }),
          {
            status: 404,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (user.otp !== otp) {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid OTP" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const otpAge = Date.now() - new Date(user.otp_created_at).getTime();
      if (otpAge > 10 * 60 * 1000) {
        return new Response(
          JSON.stringify({ success: false, message: "OTP expired" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      await supabase
        .from("users")
        .update({ is_verified: true, otp: null })
        .eq("mobile", mobile);

      return new Response(
        JSON.stringify({ success: true, user, message: "OTP verified successfully" }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-submissions") {
      const { userId, password }: AdminSubmissionsRequest = await req.json();

      if (userId !== "admin" || password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const subRes = await pool.query(
        `SELECT s.id,
          s.user_id,
          s.sakhi_name,
          s.sakhi_mobile,
          s.father_name,
          s.husband_name,
          s.state,
          s.district,
          s.assembly,
          s.halka,
          s.village,
          s.booth_number,
          s.aadhaar_front_url,
          s.aadhaar_back_url,
          s.voter_id_url,
          s.live_photo_url,
          s.ocr_data,
          s.status,
          s.created_at,
          u.name AS user_name,
          u.mobile AS user_mobile
        FROM submissions s
        LEFT JOIN users u ON u.id = s.user_id
        WHERE s.deleted_at IS NULL
        ORDER BY s.created_at DESC`
      );
      const data = subRes.rows;

      const submissions = (data || []).map((item: Record<string, unknown>) => ({
        id: item.id,
        user_id: item.user_id,
        sakhi_name: item.sakhi_name,
        sakhi_mobile: item.sakhi_mobile,
        father_name: item.father_name,
        husband_name: item.husband_name,
        state: item.state,
        district: item.district,
        assembly: item.assembly,
        halka: item.halka,
        village: item.village,
        booth_number: item.booth_number,
        aadhaar_front_url: item.aadhaar_front_url,
        aadhaar_back_url: item.aadhaar_back_url,
        voter_id_url: item.voter_id_url,
        live_photo_url: item.live_photo_url,
        ocr_data: item.ocr_data ?? null,
        status: item.status,
        created_at: item.created_at,
        user_name: item.user_name ?? null,
        user_mobile: item.user_mobile ?? null,
      }));

      return new Response(
        JSON.stringify({ success: true, submissions }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-booth-clusters") {
      const { userId, password, assembly }: AdminSubmissionsRequest = await req.json();

      if (userId !== "admin" || password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();
      const toNumber = (v: unknown) => {
        const n = Number(String(v ?? "").replace(/[^\d.-]/g, ""));
        return Number.isFinite(n) ? n : null;
      };

      type VoterRow = {
        e_assemblyname: string | null;
        boothid: string | null;
        vcardid: string | null;
        srno: string | null;
      };

      const votersAll: VoterRow[] = [];
      const pageSize = 1000;
      let from = 0;
      while (true) {
        let q = supabase
          .from("voters")
          .select("e_assemblyname, boothid, vcardid, srno")
          .range(from, from + pageSize - 1);
        if (assembly) q = q.ilike("e_assemblyname", assembly.trim());
        const { data, error } = await q;
        if (error) {
          return new Response(
            JSON.stringify({ success: false, message: error.message }),
            {
              status: 500,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }
        const rows = (data ?? []) as VoterRow[];
        votersAll.push(...rows);
        if (rows.length < pageSize) break;
        from += pageSize;
      }

      const { data: submissionsRaw, error: subError } = await supabase
        .from("submissions")
        .select("id, sakhi_name, sakhi_mobile, assembly, booth_number, ocr_data, created_at")
        .is("deleted_at", null);
      if (subError) {
        return new Response(
          JSON.stringify({ success: false, message: subError.message }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      type SakhiItem = {
        id: string;
        sakhi_name: string;
        sakhi_mobile: string;
        epic: string;
        boothid: string;
        created_at: string;
      };

      const sakhiByAssembly = new Map<string, SakhiItem[]>();
      for (const s of submissionsRaw ?? []) {
        const asm = String((s as any).assembly ?? "").trim();
        if (!asm) continue;
        if (assembly && norm(asm) !== norm(assembly)) continue;
        const ocr = (s as any).ocr_data;
        let voterLookup: Record<string, unknown> = {};
        if (Array.isArray(ocr)) {
          const item = ocr.find((x: any) => x?.label === "voter_lookup");
          if (item?.text) {
            try {
              voterLookup = JSON.parse(String(item.text));
            } catch {
              voterLookup = {};
            }
          }
        }
        const epic = String(voterLookup.vcardid ?? "").trim();
        const boothid = String(voterLookup.boothid ?? (s as any).booth_number ?? "").trim();
        const sakhi: SakhiItem = {
          id: String((s as any).id),
          sakhi_name: String((s as any).sakhi_name ?? ""),
          sakhi_mobile: String((s as any).sakhi_mobile ?? ""),
          epic,
          boothid,
          created_at: String((s as any).created_at ?? ""),
        };
        const key = norm(asm);
        const arr = sakhiByAssembly.get(key) ?? [];
        arr.push(sakhi);
        sakhiByAssembly.set(key, arr);
      }

      const votersByAssemblyBooth = new Map<string, VoterRow[]>();
      for (const v of votersAll) {
        const asm = String(v.e_assemblyname ?? "").trim();
        const booth = String(v.boothid ?? "").trim();
        if (!asm || !booth) continue;
        const key = `${norm(asm)}::${norm(booth)}`;
        const arr = votersByAssemblyBooth.get(key) ?? [];
        arr.push(v);
        votersByAssemblyBooth.set(key, arr);
      }

      const assemblyMap = new Map<
        string,
        {
          assembly: string;
          booths: Array<{
            boothid: string;
            total_unique_votes: number;
            clusters: Array<{
              cluster_no: number;
              range_start: number;
              range_end: number;
              sakhi_count: number;
              sakhis: Array<{ name: string; epic: string; mobile: string }>;
            }>;
          }>;
        }
      >();

      for (const [asmBoothKey, voters] of votersByAssemblyBooth.entries()) {
        const [asmKey, boothKey] = asmBoothKey.split("::");
        const first = voters[0];
        const assemblyName = String(first.e_assemblyname ?? "");
        const boothName = String(first.boothid ?? "");

        const uniqueByEpic = new Map<string, VoterRow>();
        voters.forEach((v) => {
          const epic = String(v.vcardid ?? "").trim();
          const k = epic ? norm(epic) : `${norm(v.srno)}::${Math.random()}`;
          if (!uniqueByEpic.has(k)) uniqueByEpic.set(k, v);
        });
        const uniqueVoters = Array.from(uniqueByEpic.values()).sort((a, b) => {
          const an = toNumber(a.srno);
          const bn = toNumber(b.srno);
          if (an !== null && bn !== null) return an - bn;
          if (an !== null) return -1;
          if (bn !== null) return 1;
          return String(a.vcardid ?? "").localeCompare(String(b.vcardid ?? ""));
        });

        const epicToCluster = new Map<string, number>();
        uniqueVoters.forEach((v, idx) => {
          const epic = String(v.vcardid ?? "").trim();
          if (!epic) return;
          const clusterNo = Math.floor(idx / 100) + 1;
          epicToCluster.set(norm(epic), clusterNo);
        });

        const asmSakhis = sakhiByAssembly.get(asmKey) ?? [];
        const boothSakhis = asmSakhis.filter((s) => norm(s.boothid) === boothKey);
        const clusterMap = new Map<number, Array<{ name: string; epic: string; mobile: string }>>();
        boothSakhis.forEach((s) => {
          const cNo = epicToCluster.get(norm(s.epic));
          if (!cNo) return;
          const arr = clusterMap.get(cNo) ?? [];
          arr.push({ name: s.sakhi_name, epic: s.epic, mobile: s.sakhi_mobile });
          clusterMap.set(cNo, arr);
        });

        const clusterCount = Math.max(1, Math.ceil(uniqueVoters.length / 100));
        const clusters = Array.from({ length: clusterCount }, (_, i) => {
          const clusterNo = i + 1;
          const start = i * 100 + 1;
          const end = Math.min((i + 1) * 100, uniqueVoters.length);
          const sakhis = clusterMap.get(clusterNo) ?? [];
          return {
            cluster_no: clusterNo,
            range_start: start,
            range_end: end,
            sakhi_count: sakhis.length,
            sakhis,
          };
        });

        const asmObj = assemblyMap.get(asmKey) ?? { assembly: assemblyName, booths: [] };
        asmObj.booths.push({
          boothid: boothName,
          total_unique_votes: uniqueVoters.length,
          clusters,
        });
        assemblyMap.set(asmKey, asmObj);
      }

      const assemblies = Array.from(assemblyMap.values()).map((a) => {
        a.booths.sort((x, y) => x.boothid.localeCompare(y.boothid, undefined, { numeric: true }));
        const totalVotes = a.booths.reduce((sum, b) => sum + b.total_unique_votes, 0);
        return {
          assembly: a.assembly,
          total_unique_booths: a.booths.length,
          total_unique_votes: totalVotes,
          booths: a.booths,
        };
      });
      assemblies.sort((a, b) => a.assembly.localeCompare(b.assembly));

      return new Response(
        JSON.stringify({ success: true, assemblies }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-upload-locations") {
      const { userId, password, clearExisting, rows }: AdminUploadLocationsRequest = await req.json();

      if (userId !== "admin" || password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (!Array.isArray(rows) || rows.length === 0) {
        return new Response(
          JSON.stringify({ success: false, message: "No rows provided" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (clearExisting) {
        const { error: deleteError } = await supabase.from("locations").delete().neq("id", "00000000-0000-0000-0000-000000000000");
        if (deleteError) {
          return new Response(
            JSON.stringify({ success: false, message: deleteError.message }),
            {
              status: 500,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }
      }

      const cleanRows = rows
        .map((row) => ({
          state: row.state?.trim() ?? "",
          district: row.district?.trim() ?? "",
          assembly: row.assembly?.trim() ?? "",
          halka: row.halka?.trim() ?? "",
          village: row.village?.trim() ?? "",
          booth_number: row.booth_number?.trim() ?? "",
        }))
        .filter((row) => row.state && row.district && row.assembly && row.halka && row.village);

      const { error: insertError } = await supabase.from("locations").insert(cleanRows);
      if (insertError) {
        return new Response(
          JSON.stringify({ success: false, message: insertError.message }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      return new Response(
        JSON.stringify({ success: true, inserted: cleanRows.length }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-upload-voters") {
      const { userId, password, rows }: AdminUploadVotersRequest = await req.json();

      if (userId !== "admin" || password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (!Array.isArray(rows) || rows.length === 0) {
        return new Response(
          JSON.stringify({ success: false, message: "No rows provided" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const parseAge = (v: unknown): number | null => {
        if (v === null || v === undefined || v === "") return null;
        const n = Number(typeof v === "string" ? String(v).trim() : v);
        return Number.isFinite(n) ? Math.trunc(n) : null;
      };

      /** EPIC must be non-empty; stored uppercase trimmed to match unique index */
      const normalizeEpic = (v: unknown): string | null => {
        const s = String(v ?? "").trim();
        if (!s) return null;
        return s.toUpperCase();
      };

      const skippedNoEpic = rows.reduce((n, row) => {
        return normalizeEpic(row.vcardid) ? n : n + 1;
      }, 0);

      type VoterRow = {
        e_first_name: string | null;
        e_middle_name: string | null;
        sex: string | null;
        age: number | null;
        vcardid: string;
        house_no: string | null;
        part_no: string | null;
        srno: string | null;
        boothid: string | null;
        familyid: string | null;
        full_name: string | null;
        e_assemblyname: string | null;
      };

      const mapped = rows
        .map((row) => {
          const vcardid = normalizeEpic(row.vcardid);
          return {
            e_first_name: String(row.e_first_name ?? "").trim() || null,
            e_middle_name: String(row.e_middle_name ?? "").trim() || null,
            sex: String(row.sex ?? "").trim() || null,
            age: parseAge(row.age),
            vcardid,
            house_no: String(row.house_no ?? "").trim() || null,
            part_no: String(row.part_no ?? "").trim() || null,
            srno: String(row.srno ?? "").trim() || null,
            boothid: String(row.boothid ?? "").trim() || null,
            familyid: String(row.familyid ?? "").trim() || null,
            full_name: String(row.full_name ?? "").trim() || null,
            e_assemblyname: String(row.e_assemblyname ?? "").trim() || null,
          };
        })
        .filter((row): row is VoterRow => row.vcardid !== null);

      if (mapped.length === 0) {
        return new Response(
          JSON.stringify({
            success: false,
            message: "No valid voter rows: har row me EPIC (vcardid) zaroori hai.",
            skippedNoEpic,
          }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      /** Same chunk me duplicate EPIC ek hi baar insert (last row wins) */
      const epicToRow = new Map<string, VoterRow>();
      for (const row of mapped) {
        epicToRow.set(row.vcardid, row);
      }
      const dedupedRows = [...epicToRow.values()];
      const skippedDuplicateInChunk = mapped.length - dedupedRows.length;

      let insertedNew = 0;
      const { data: rpcInserted, error: rpcChunkErr } = await supabase.rpc("admin_voters_upsert_chunk", {
        p_rows: dedupedRows,
      });

      if (!rpcChunkErr && rpcInserted !== null && rpcInserted !== undefined) {
        insertedNew = Number(rpcInserted);
      } else {
        const { data: insertedRows, error: upsertError } = await supabase
          .from("voters")
          .upsert(dedupedRows, { onConflict: "vcardid", ignoreDuplicates: true })
          .select("id");

        if (upsertError) {
          const hint =
            String(upsertError.message).includes("unique or exclusion constraint") ||
            String(upsertError.message).includes("ON CONFLICT")
              ? " Database me voters.vcardid par UNIQUE index zaroori hai — latest migration apply karein (idx_voters_vcardid)."
              : "";
          const rpcHint = rpcChunkErr
            ? ` RPC: ${rpcChunkErr.message}.`
            : "";
          return new Response(
            JSON.stringify({ success: false, message: upsertError.message + hint + rpcHint }),
            {
              status: 500,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }
        insertedNew = Array.isArray(insertedRows) ? insertedRows.length : 0;
      }

      const skippedDuplicateEpic = Math.max(0, dedupedRows.length - insertedNew);

      return new Response(
        JSON.stringify({
          success: true,
          submittedWithEpic: mapped.length,
          dedupedInChunk: dedupedRows.length,
          insertedNew,
          skippedNoEpic,
          skippedDuplicateInChunk,
          skippedDuplicateEpic,
        }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-voters-count") {
      const body = await req.json().catch(() => ({}));
      const userId = body?.userId as string | undefined;
      const password = body?.password as string | undefined;

      if (userId !== "admin" || password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const { data: statsJson, error: rpcError } = await supabase.rpc("admin_voter_upload_stats");

      if (!rpcError && statsJson && typeof statsJson === "object") {
        const s = statsJson as {
          total?: unknown;
          assemblyWise?: unknown;
          boothDistinct?: unknown;
        };
        const total =
          typeof s.total === "number" ? s.total : Number(s.total ?? 0);
        const assemblyWise = Array.isArray(s.assemblyWise) ? s.assemblyWise : [];
        const boothDistinct =
          typeof s.boothDistinct === "number"
            ? s.boothDistinct
            : Number(s.boothDistinct ?? 0);

        return new Response(
          JSON.stringify({
            success: true,
            count: Number.isFinite(total) ? total : 0,
            assemblyWise,
            boothDistinct: Number.isFinite(boothDistinct) ? boothDistinct : 0,
          }),
          {
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const { count, error: countError } = await supabase
        .from("voters")
        .select("*", { count: "exact", head: true });

      if (countError) {
        return new Response(
          JSON.stringify({
            success: false,
            message: rpcError?.message ?? countError.message,
          }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          count: count ?? 0,
          assemblyWise: [],
          boothDistinct: null,
        }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-voter-summary-assemblies") {
      const body = await req.json().catch(() => ({}));
      if (body?.userId !== "admin" || body?.password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }
      const filter = typeof body?.filter === "string" ? body.filter : "";
      const limit = Math.min(Math.max(Number(body?.limit) || 200, 1), 500);
      const { data, error: rpcErr } = await supabase.rpc("admin_voter_assembly_list", {
        p_filter: filter,
        p_limit: limit,
      });
      if (rpcErr) {
        return new Response(
          JSON.stringify({ success: false, message: rpcErr.message }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }
      return new Response(
        JSON.stringify({ success: true, assemblies: data ?? [] }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-voter-summary-booths") {
      const body = await req.json().catch(() => ({}));
      if (body?.userId !== "admin" || body?.password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }
      const assembly = String(body?.assembly ?? "").trim();
      if (!assembly) {
        return new Response(
          JSON.stringify({ success: false, message: "assembly is required" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }
      const limit = Math.min(Math.max(Number(body?.limit) || 100, 1), 500);
      const offset = Math.max(Number(body?.offset) || 0, 0);
      const { data, error: rpcErr } = await supabase.rpc("admin_voter_booths_page", {
        p_assembly: assembly,
        p_limit: limit,
        p_offset: offset,
      });
      if (rpcErr) {
        return new Response(
          JSON.stringify({ success: false, message: rpcErr.message }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }
      return new Response(
        JSON.stringify({ success: true, ...(typeof data === "object" && data !== null ? data : { rows: [] }) }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-voter-summary-refresh") {
      const body = await req.json().catch(() => ({}));
      if (body?.userId !== "admin" || body?.password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }
      const { error: refErr } = await supabase.rpc("admin_refresh_voter_assembly_summary");
      if (refErr) {
        return new Response(
          JSON.stringify({ success: false, message: refErr.message }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }
      return new Response(
        JSON.stringify({ success: true }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-create-user") {
      const payload: AdminCreateUserRequest = await req.json();
      if (payload.userId !== "admin" || payload.password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (!payload.name || !payload.mobile || !payload.preferred_assembly) {
        return new Response(
          JSON.stringify({ success: false, message: "Name, mobile, and assembly are required" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const { data: existingUser } = await supabase
        .from("users")
        .select("id")
        .eq("mobile", payload.mobile)
        .maybeSingle();

      if (existingUser) {
        const updateRow: Record<string, unknown> = {
          name: payload.name,
          preferred_assembly: payload.preferred_assembly,
        };
        if (payload.profile_data !== undefined) {
          updateRow.profile_data = payload.profile_data;
        }
        const { error: updateError } = await supabase
          .from("users")
          .update(updateRow)
          .eq("mobile", payload.mobile);

        if (updateError) {
          return new Response(
            JSON.stringify({ success: false, message: updateError.message }),
            {
              status: 400,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }
      } else {
        const insertRow: Record<string, unknown> = {
          name: payload.name,
          mobile: payload.mobile,
          preferred_assembly: payload.preferred_assembly,
          is_verified: false,
        };
        if (payload.profile_data !== undefined) {
          insertRow.profile_data = payload.profile_data;
        }
        const { error: insertError } = await supabase
          .from("users")
          .insert(insertRow);

        if (insertError) {
          return new Response(
            JSON.stringify({ success: false, message: insertError.message }),
            {
              status: 400,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }
      }

      return new Response(
        JSON.stringify({ success: true }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-upload-users") {
      const payload: AdminUploadUsersRequest = await req.json();
      if (payload.userId !== "admin" || payload.password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (!Array.isArray(payload.users) || payload.users.length === 0) {
        return new Response(
          JSON.stringify({ success: false, message: "No users provided" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      let created = 0;
      let updated = 0;

      for (const row of payload.users) {
        if (!row.name || !row.mobile || !row.preferred_assembly) {
          continue;
        }

        const { data: existingUser } = await supabase
          .from("users")
          .select("id")
          .eq("mobile", row.mobile)
          .maybeSingle();

        const updateRow: Record<string, unknown> = {
          name: row.name,
          preferred_assembly: row.preferred_assembly,
        };
        if (row.profile_data !== undefined) {
          updateRow.profile_data = row.profile_data;
        }

        if (existingUser) {
          const { error: updateError } = await supabase
            .from("users")
            .update(updateRow)
            .eq("mobile", row.mobile);
          if (!updateError) updated += 1;
        } else {
          const insertRow: Record<string, unknown> = {
            name: row.name,
            mobile: row.mobile,
            preferred_assembly: row.preferred_assembly,
            is_verified: false,
          };
          if (row.profile_data !== undefined) {
            insertRow.profile_data = row.profile_data;
          }
          const { error: insertError } = await supabase
            .from("users")
            .insert(insertRow);
          if (!insertError) created += 1;
        }
      }

      return new Response(
        JSON.stringify({ success: true, created, updated }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-list-incharges") {
      const payload: AdminListInchargesRequest = await req.json();
      if (payload.userId !== "admin" || payload.password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const pageSize = 1000;
      const search = payload.search?.trim();
      const allRows: Array<{
        id: string;
        name: string;
        mobile: string;
        preferred_assembly: string | null;
        profile_data: unknown;
        is_verified: boolean;
        created_at: string;
      }> = [];

      let from = 0;
      while (true) {
        let listQuery = supabase
          .from("users")
          .select("id, name, mobile, preferred_assembly, profile_data, is_verified, created_at")
          .order("name", { ascending: true })
          .range(from, from + pageSize - 1);

        if (search) {
          listQuery = listQuery.ilike("name", `%${search}%`);
        }

        const { data: page, error: listError } = await listQuery;
        if (listError) {
          return new Response(
            JSON.stringify({ success: false, message: listError.message }),
            {
              status: 500,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }

        if (!page?.length) break;
        allRows.push(...page);
        if (page.length < pageSize) break;
        from += pageSize;
      }

      return new Response(
        JSON.stringify({ success: true, incharges: allRows }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-delete-user") {
      const payload: AdminDeleteUserRequest = await req.json();
      if (payload.userId !== "admin" || payload.password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (!payload.targetUserId?.trim()) {
        return new Response(
          JSON.stringify({ success: false, message: "targetUserId required" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const { error: delError } = await supabase.from("users").delete().eq("id", payload.targetUserId.trim());

      if (delError) {
        return new Response(
          JSON.stringify({ success: false, message: delError.message }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      return new Response(
        JSON.stringify({ success: true }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "admin-bulk-delete-incharges") {
      const payload: AdminBulkDeleteInchargesRequest = await req.json();
      if (payload.userId !== "admin" || payload.password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const pageSize = 1000;
      const idsToDelete: string[] = [];
      let from = 0;

      while (true) {
        const { data: page, error: fetchError } = await supabase
          .from("users")
          .select("id, profile_data")
          .not("profile_data", "is", null)
          .range(from, from + pageSize - 1);

        if (fetchError) {
          return new Response(
            JSON.stringify({ success: false, message: fetchError.message }),
            {
              status: 500,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }

        if (!page?.length) break;

        for (const row of page) {
          const pd = row.profile_data as Record<string, unknown> | null;
          const des = pd?.Designation ?? pd?.designation;
          if (typeof des === "string" && des.trim().length > 0) {
            idsToDelete.push(row.id);
          }
        }

        if (page.length < pageSize) break;
        from += pageSize;
      }

      const chunkSize = 200;
      for (let i = 0; i < idsToDelete.length; i += chunkSize) {
        const chunk = idsToDelete.slice(i, i + chunkSize);
        const { error: delErr } = await supabase.from("users").delete().in("id", chunk);
        if (delErr) {
          return new Response(
            JSON.stringify({ success: false, message: delErr.message }),
            {
              status: 500,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }
      }

      return new Response(
        JSON.stringify({ success: true, deleted: idsToDelete.length }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "ocr-extract") {
      const { userId, password, imageUrl, imageBase64, docType }: OCRExtractRequest = await req.json();

      if (userId !== "admin" || password !== "admin@123") {
        return new Response(
          JSON.stringify({ success: false, message: "Invalid admin credentials" }),
          {
            status: 401,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const serviceAccountKey = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
      if (serviceAccountKey) {
        try {
          const accessToken = await createGoogleAccessToken(serviceAccountKey);
          let imageContent = imageBase64 || "";
          if (!imageContent) {
            imageContent = await fetchImageAsBase64(imageUrl);
          }

          const visionResponse = await fetch("https://vision.googleapis.com/v1/images:annotate", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              requests: [
                {
                  image: { content: imageContent },
                  features: [{ type: "TEXT_DETECTION" }],
                },
              ],
            }),
          });

          const visionResult = await visionResponse.json();
          const extractedText =
            visionResult?.responses?.[0]?.fullTextAnnotation?.text ??
            visionResult?.responses?.[0]?.textAnnotations?.[0]?.description ??
            "";

          return new Response(
            JSON.stringify({
              success: visionResponse.ok,
              status: visionResponse.status,
              extractedText,
              docType: docType ?? "document",
              raw: visionResult,
              message: visionResponse.ok
                ? "OCR success"
                : visionResult?.error?.message || "Google Vision OCR failed",
            }),
            {
              status: visionResponse.ok ? 200 : 400,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        } catch (ocrError) {
          return new Response(
            JSON.stringify({
              success: false,
              message: ocrError instanceof Error ? ocrError.message : "Google Vision OCR failed",
            }),
            {
              status: 500,
              headers: {
                ...corsHeaders,
                "Content-Type": "application/json",
              },
            }
          );
        }
      }

      const ocrApiUrl = process.env.OCR_API_URL;
      const sessionSecret = process.env.SESSION_SECRET;
      if (!ocrApiUrl || !sessionSecret) {
        return new Response(
          JSON.stringify({
            success: false,
            message: "Set GOOGLE_SERVICE_ACCOUNT_KEY (recommended) or OCR_API_URL + SESSION_SECRET in function env",
          }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const ocrResponse = await fetch(ocrApiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "SESSION_SECRET": sessionSecret,
        },
        body: JSON.stringify({
          image_url: imageUrl,
          image_base64: imageBase64,
          doc_type: docType ?? "document",
        }),
      });

      const ocrResult = await ocrResponse.json();
      const extractedText =
        ocrResult?.text ??
        ocrResult?.extracted_text ??
        ocrResult?.data?.text ??
        ocrResult?.result?.text ??
        "";

      return new Response(
        JSON.stringify({
          success: ocrResponse.ok,
          status: ocrResponse.status,
          extractedText,
          raw: ocrResult,
          message: ocrResponse.ok ? "OCR success" : ocrResult?.message || "OCR failed",
        }),
        {
          status: ocrResponse.ok ? 200 : 400,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "lookup-voter") {
      const payload: LookupVoterRequest = await req.json();
      const epic = payload.epic?.trim();
      if (!epic) {
        return new Response(
          JSON.stringify({ success: false, message: "EPIC / vcardid required" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const epicNorm = epic.toUpperCase();
      const { data: rows, error: lookupError } = await supabase
        .from("voters")
        .select("*")
        .eq("vcardid", epicNorm)
        .limit(100);

      if (lookupError) {
        return new Response(
          JSON.stringify({ success: false, message: lookupError.message }),
          {
            status: 500,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      if (!rows?.length) {
        return new Response(
          JSON.stringify({ success: true, voter: null }),
          {
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const assembly = payload.assembly?.trim();
      let voter = rows[0];
      if (assembly && rows.length > 1) {
        const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
        const a = norm(assembly);
        const match = rows.find((r: { e_assemblyname?: string | null }) => {
          const ra = norm(r.e_assemblyname ?? "");
          return ra === a || ra.includes(a) || a.includes(ra);
        });
        if (match) voter = match;
      }

      return new Response(
        JSON.stringify({ success: true, voter }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "create-submission") {
      const payload: CreateSubmissionRequest = await req.json();

      if (!payload?.userId) {
        return new Response(
          JSON.stringify({ success: false, message: "Missing userId" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const mobileNorm = String(payload.sakhi_mobile ?? "")
        .replace(/\D/g, "")
        .slice(0, 10);
      const mobileErr = validateIndianMobile10Edge(mobileNorm);
      if (mobileErr) {
        return new Response(JSON.stringify({ success: false, message: mobileErr }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const aadhaarDigits = String(payload.aadhaar_number ?? "")
        .replace(/\D/g, "")
        .slice(0, 12);
      const aadhaarErr = validateAadhaar12Edge(aadhaarDigits);
      if (aadhaarErr) {
        return new Response(JSON.stringify({ success: false, message: aadhaarErr }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: mobileTaken, error: rpcDupErr } = await supabase.rpc("submission_mobile_taken", {
        p_ten_digits: mobileNorm,
      });
      if (!rpcDupErr && mobileTaken === true) {
        return new Response(
          JSON.stringify({
            success: false,
            message: "Is mobile number par pehle se submission ho chuka hai — doosra number use karein.",
          }),
          {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }
      if (rpcDupErr) {
        const { data: existingRow } = await supabase
          .from("submissions")
          .select("id")
          .eq("sakhi_mobile", mobileNorm)
          .is("deleted_at", null)
          .maybeSingle();
        if (existingRow) {
          return new Response(
            JSON.stringify({
              success: false,
              message: "Is mobile number par pehle se submission ho chuka hai — doosra number use karein.",
            }),
            {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
      }

      const { error: insertError, data } = await supabase
        .from("submissions")
        .insert({
          user_id: payload.userId,
          sakhi_name: payload.sakhi_name,
          sakhi_mobile: mobileNorm,
          father_name: payload.father_name,
          husband_name: payload.husband_name,
          state: payload.state,
          district: payload.district,
          assembly: payload.assembly,
          halka: payload.halka,
          village: payload.village,
          booth_number: payload.booth_number ?? "",
          aadhaar_front_url: payload.aadhaar_front_url ?? null,
          aadhaar_back_url: payload.aadhaar_back_url ?? null,
          voter_id_url: payload.voter_id_url ?? null,
          live_photo_url: payload.live_photo_url ?? null,
          ocr_data: payload.ocr_data ?? null,
        })
        .select("id")
        .single();

      if (insertError) {
        return new Response(
          JSON.stringify({ success: false, message: insertError.message }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      return new Response(
        JSON.stringify({ success: true, id: data?.id }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "user-submissions") {
      const { userId }: UserSubmissionsRequest = await req.json();

      if (!userId) {
        return new Response(
          JSON.stringify({ success: false, message: "Missing userId" }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      const { data, error } = await supabase
        .from("submissions")
        .select("*")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) {
        return new Response(
          JSON.stringify({ success: false, message: error.message }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      return new Response(
        JSON.stringify({ success: true, submissions: data || [] }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "location-submission-count") {
      const payload: LocationCountRequest = await req.json();
      const { state, district, assembly, halka, village } = payload;

      const { count, error } = await supabase
        .from("submissions")
        .select("*", { count: "exact", head: true })
        .eq("state", state)
        .eq("district", district)
        .eq("assembly", assembly)
        .eq("halka", halka)
        .eq("village", village)
        .is("deleted_at", null);

      if (error) {
        return new Response(
          JSON.stringify({ success: false, message: error.message }),
          {
            status: 400,
            headers: {
              ...corsHeaders,
              "Content-Type": "application/json",
            },
          }
        );
      }

      return new Response(
        JSON.stringify({ success: true, count: count || 0 }),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
        }
      );
    }

    if (action === "soft-delete-submission") {
      const payload: SoftDeleteSubmissionRequest = await req.json();
      if (!payload?.submissionId || !payload?.userId) {
        return new Response(JSON.stringify({ success: false, message: "Missing submissionId or userId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const isAdmin = payload.userId === "admin" && payload.password === "admin@123";
      const { data: row, error: fetchErr } = await supabase
        .from("submissions")
        .select("id, user_id, deleted_at")
        .eq("id", payload.submissionId)
        .maybeSingle();
      if (fetchErr || !row) {
        return new Response(JSON.stringify({ success: false, message: "Submission not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (row.deleted_at) {
        return new Response(JSON.stringify({ success: false, message: "Already removed" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!isAdmin && row.user_id !== payload.userId) {
        return new Response(JSON.stringify({ success: false, message: "Not allowed" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { error: upErr } = await supabase
        .from("submissions")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", payload.submissionId);
      if (upErr) {
        return new Response(JSON.stringify({ success: false, message: upErr.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "update-submission") {
      const payload: UpdateSubmissionRequest = await req.json();
      if (!payload?.submissionId || !payload?.userId) {
        return new Response(JSON.stringify({ success: false, message: "Missing submissionId or userId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const isAdmin = payload.userId === "admin" && payload.password === "admin@123";
      const { data: row, error: fetchErr } = await supabase
        .from("submissions")
        .select("*")
        .eq("id", payload.submissionId)
        .maybeSingle();
      if (fetchErr || !row) {
        return new Response(JSON.stringify({ success: false, message: "Submission not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (row.deleted_at) {
        return new Response(JSON.stringify({ success: false, message: "Cannot edit removed submission" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!isAdmin && row.user_id !== payload.userId) {
        return new Response(JSON.stringify({ success: false, message: "Not allowed" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (payload.sakhi_name !== undefined) updates.sakhi_name = String(payload.sakhi_name).trim();
      if (payload.father_name !== undefined) updates.father_name = String(payload.father_name).trim();
      if (payload.husband_name !== undefined) updates.husband_name = String(payload.husband_name).trim();
      if (payload.state !== undefined) updates.state = String(payload.state).trim();
      if (payload.district !== undefined) updates.district = String(payload.district).trim();
      if (payload.assembly !== undefined) updates.assembly = String(payload.assembly).trim();
      if (payload.halka !== undefined) updates.halka = String(payload.halka).trim();
      if (payload.village !== undefined) updates.village = String(payload.village).trim();
      if (payload.booth_number !== undefined) updates.booth_number = String(payload.booth_number).trim();

      if (payload.sakhi_mobile !== undefined) {
        const mobileNorm = String(payload.sakhi_mobile).replace(/\D/g, "").slice(0, 10);
        const mobileErr = validateIndianMobile10Edge(mobileNorm);
        if (mobileErr) {
          return new Response(JSON.stringify({ success: false, message: mobileErr }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const { data: dup } = await supabase
          .from("submissions")
          .select("id")
          .eq("sakhi_mobile", mobileNorm)
          .neq("id", payload.submissionId)
          .is("deleted_at", null)
          .maybeSingle();
        if (dup) {
          return new Response(
            JSON.stringify({
              success: false,
              message: "Is mobile number par pehle se submission hai.",
            }),
            {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            }
          );
        }
        updates.sakhi_mobile = mobileNorm;
      }

      if (isAdmin && payload.status !== undefined && String(payload.status).trim() !== "") {
        updates.status = String(payload.status).trim();
      }

      const { error: upErr } = await supabase.from("submissions").update(updates).eq("id", payload.submissionId);
      if (upErr) {
        return new Response(JSON.stringify({ success: false, message: upErr.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list-locations") {
      const body = await req.json().catch(() => ({}));
      const preferredAssembly =
        typeof body?.preferred_assembly === "string" ? body.preferred_assembly.trim() : "";
      const pageSize = Math.min(Math.max(Number(body?.pageSize) || 1000, 1), 5000);
      const from = Math.max(Number(body?.from) || 0, 0);

      let q = supabase
        .from("locations")
        .select("state, district, assembly, halka, village, booth_number")
        .range(from, from + pageSize - 1);

      if (preferredAssembly) {
        q = q.eq("assembly", preferredAssembly);
      }

      const { data, error } = await q;
      if (error) {
        return new Response(JSON.stringify({ success: false, message: error.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ success: true, data: data ?? [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list-assemblies") {
      const r = await pool.query(
        `SELECT DISTINCT assembly FROM locations WHERE assembly IS NOT NULL AND trim(assembly) <> '' ORDER BY assembly`
      );
      const assemblies = r.rows.map((row) => row.assembly as string);
      return new Response(JSON.stringify({ success: true, assemblies }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({ success: false, message: "Invalid action" }),
      {
        status: 400,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
        },
      }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return new Response(
      JSON.stringify({ success: false, message: msg }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
        },
      }
    );
  }
}
