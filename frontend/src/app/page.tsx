"use client";

import React from "react";
import { useAuth } from "@/context/AuthContext";
import { FleetCommandCentre } from "@/components/FleetCommandCentre";
import { LandingPage } from "@/components/landing/LandingPage";

export default function HomePage() {
  const { user, loading } = useAuth();

  if (loading) {
    return null;
  }

  if (!user) {
    return <LandingPage />;
  }

  return <FleetCommandCentre />;
}
