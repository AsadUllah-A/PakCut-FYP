import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=auth`);
  }

  const cookieStore = await cookies();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        },
      },
    }
  );

  // Exchange the OAuth code for an authenticated session.
  const { error: exchangeError } =
    await supabase.auth.exchangeCodeForSession(code);

  if (exchangeError) {
    console.error("OAuth session exchange failed:", exchangeError.message);
    return NextResponse.redirect(`${origin}/login?error=auth`);
  }

  // Verify the authenticated user using Supabase Auth.
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    console.error("OAuth user verification failed:", userError?.message);
    return NextResponse.redirect(`${origin}/login?error=auth`);
  }

  const metadata = user.user_metadata ?? {};
  const emailName = user.email?.split("@")[0] ?? "";

  const fullName =
    metadata.full_name ||
    metadata.name ||
    emailName ||
    "User";

  const avatarUrl =
    metadata.avatar_url ||
    metadata.picture ||
    null;

  // Create the profile if it is missing.
  // Do not overwrite an existing profile's user-edited information.
  const { error: profileError } = await supabase
    .from("profiles")
    .upsert(
      {
        id: user.id,
        full_name: fullName,
        avatar_url: avatarUrl,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "id",
        ignoreDuplicates: true,
      }
    );

  if (profileError) {
    console.error("OAuth profile creation failed:", {
      userId: user.id,
      code: profileError.code,
      message: profileError.message,
    });

    return NextResponse.redirect(
      `${origin}/login?error=profile`
    );
  }

  return NextResponse.redirect(`${origin}/dashboard`);
}