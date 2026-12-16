"use client";

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { auth, initFirebaseAnalytics } from "@/lib/firebase/client";
import {
  createOrBootstrapUserProfile,
  getUserProfile,
  updateOwnUserProfile,
  writeAuditLog,
  type ActorMeta,
} from "@/lib/firebase/firestore-service";
import { getPermissions, type RolePermissions } from "@/lib/constants";
import type { TeamUser } from "@/types";

interface AuthContextValue {
  firebaseUser: User | null;
  profile: TeamUser | null;
  actor: ActorMeta | null;
  permissions: RolePermissions;
  loading: boolean;
  permissionError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  updateOwnAccount: (updates: {
    fullName: string;
    department: string;
    phone: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<TeamUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const inFlightProfileRef = useRef<Map<string, Promise<TeamUser | null>>>(new Map());

  useEffect(() => {
    void initFirebaseAnalytics();
  }, []);

  const loadProfile = (user: User): Promise<TeamUser | null> => {
    const existingPromise = inFlightProfileRef.current.get(user.uid);
    if (existingPromise) return existingPromise;

    const promise = (async () => {
      setPermissionError(null);
      try {
        let userDoc = await getUserProfile(user.uid);
        if (!userDoc) {
          userDoc = await createOrBootstrapUserProfile({
            uid: user.uid,
            email: user.email || "",
            fullName: user.displayName || user.email?.split("@")[0] || "UK Visas & Immigration User",
          });
        }
        setProfile(userDoc);
        return userDoc;
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || "";
        const msg = err instanceof Error ? err.message : String(err);
        if (code === "permission-denied" || msg.toLowerCase().includes("insufficient permissions")) {
          setPermissionError(
            "Your account does not currently have database permissions. Contact your administrator."
          );
        } else {
          setPermissionError(msg);
        }
        setProfile(null);
        return null;
      } finally {
        inFlightProfileRef.current.delete(user.uid);
      }
    })();

    inFlightProfileRef.current.set(user.uid, promise);
    return promise;
  };

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    let resolved = false;
    const fallbackTimer = window.setTimeout(() => {
      if (!resolved) {
        setLoading(false);
      }
    }, 5000);

    const unsub = onAuthStateChanged(auth, async (user) => {
      resolved = true;
      window.clearTimeout(fallbackTimer);
      setFirebaseUser(user);
      if (user) {
        await Promise.race([
          loadProfile(user),
          new Promise<null>((resolve) =>
            window.setTimeout(() => resolve(null), 6000)
          ),
        ]);
      } else {
        setProfile(null);
        setPermissionError(null);
      }
      setLoading(false);
    });
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    if (!auth) {
      const err = new Error("Authentication service is not configured.") as Error & { code: string };
      err.code = "auth/not-configured";
      throw err;
    }
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const loaded = await loadProfile(cred.user);
    if (loaded && loaded.active) {
      await writeAuditLog(
        {
          uid: loaded.uid,
          name: loaded.fullName,
          email: loaded.email,
          role: loaded.role,
        },
        {
          action: "LOGIN",
          entityType: "System",
          entityId: loaded.uid,
          entityName: loaded.fullName,
          details: `Signed in to UK Visas & Immigration (${loaded.role})`,
        }
      ).catch(() => {});
    }
  };

  const sendResetEmail = async (email: string) => {
    if (!auth) {
      const err = new Error("Authentication service is not configured.") as Error & { code: string };
      err.code = "auth/not-configured";
      throw err;
    }
    await sendPasswordResetEmail(auth, email.trim());
  };

  const updateOwnAccount = async (updates: {
    fullName: string;
    department: string;
    phone: string;
  }) => {
    if (!firebaseUser || !profile) return;
    await updateProfile(firebaseUser, { displayName: updates.fullName.trim() });
    await updateOwnUserProfile(firebaseUser.uid, updates, {
      uid: profile.uid,
      name: updates.fullName.trim(),
      email: profile.email,
      role: profile.role,
    });
    await loadProfile(firebaseUser);
  };

  const logout = async () => {
    if (auth) {
      await signOut(auth);
    }
    setProfile(null);
    setPermissionError(null);
  };

  const refreshProfile = async () => {
    if (firebaseUser) {
      await loadProfile(firebaseUser);
    }
  };

  const getIdToken = async () => {
    if (!firebaseUser) return null;
    return firebaseUser.getIdToken();
  };

  const actor: ActorMeta | null = useMemo(() => {
    if (!profile) return null;
    return {
      uid: profile.uid,
      name: profile.fullName,
      email: profile.email,
      role: profile.role,
    };
  }, [profile]);

  const permissions = useMemo(
    () => getPermissions(profile?.role),
    [profile?.role]
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        actor,
        permissions,
        loading,
        permissionError,
        signIn,
        sendResetEmail,
        updateOwnAccount,
        logout,
        refreshProfile,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
