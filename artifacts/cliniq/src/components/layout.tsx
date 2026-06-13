import React from "react";
import { Link, useLocation } from "wouter";
import { Stethoscope, LayoutDashboard, History as HistoryIcon, PlusCircle, Users, Pill, Settings, Sparkles } from "lucide-react";
import { motion } from "framer-motion";

import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarProvider,
} from "@/components/ui/sidebar";

export function AppSidebar() {
  const [location] = useLocation();

  const menuItems = [
    { href: "/", label: "Dashboard", icon: LayoutDashboard, testId: "link-nav-dashboard" },
    { href: "/consultation/new", label: "New Consultation", icon: PlusCircle, testId: "link-nav-new" },
    { href: "/history", label: "History", icon: HistoryIcon, testId: "link-nav-history" },
    { href: "/patients", label: "Patient Timelines", icon: Users, testId: "link-nav-patients" },
    { href: "/prescriptions", label: "Prescriptions", icon: Pill, testId: "link-nav-prescriptions" },
  ];

  return (
    <Sidebar className="border-r border-sidebar-border/30 bg-sidebar text-sidebar-foreground shadow-premium" data-testid="sidebar">
      <SidebarHeader className="p-5 border-b border-sidebar-border/30">
        <div className="flex items-center gap-2.5 px-1.5">
          <div className="bg-gradient-to-tr from-teal-700 to-teal-500 p-2 rounded-xl shadow-md shadow-teal-700/10">
            <Stethoscope className="w-5 h-5 text-white" />
          </div>
          <div className="flex flex-col">
            <span className="font-black text-lg tracking-tight text-teal-800 dark:text-teal-400">
              ClinIQ
            </span>
            <span className="text-[10px] text-muted-foreground/80 font-bold tracking-widest uppercase">Clinical Copilot</span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent className="flex flex-col justify-between h-full py-4 bg-sidebar">
        <div className="space-y-6">
          <SidebarGroup>
            <SidebarGroupLabel className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest px-4 pb-1">
              Workspace
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="space-y-1">
                {menuItems.map((item) => {
                  const isActive = item.href === "/" 
                    ? location === "/" 
                    : location.startsWith(item.href);

                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive}
                        tooltip={item.label}
                        className={`relative w-full transition-all duration-200 rounded-xl py-2 px-3 flex items-center gap-3 ${
                          isActive 
                            ? "bg-teal-500/10 text-teal-800 dark:text-teal-450 font-bold" 
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                        }`}
                      >
                        <Link href={item.href} data-testid={item.testId} className="flex items-center gap-3 w-full">
                          <item.icon className={`w-4 h-4 transition-transform duration-200 ${isActive ? "text-teal-600 dark:text-teal-405 scale-105" : "text-muted-foreground group-hover:text-foreground"}`} />
                          <span className="text-sm">{item.label}</span>
                          {isActive && (
                            <motion.span 
                              layoutId="active-indicator" 
                              className="absolute right-3 w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400" 
                              transition={{ type: "spring", stiffness: 300, damping: 30 }}
                            />
                          )}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </div>

        {/* Administration tucked beautifully at the bottom */}
        <div className="px-4 pt-4 border-t border-sidebar-border/30">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={location === "/settings"}
                tooltip="Clinic Settings"
                className={`w-full rounded-xl transition-all duration-200 flex items-center gap-3 py-2.5 px-3 ${
                  location === "/settings" 
                    ? "bg-teal-500/10 text-teal-800 dark:text-teal-450 font-bold" 
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                }`}
              >
                <Link href="/settings" data-testid="link-nav-settings" className="flex items-center gap-3 w-full">
                  <Settings className={`w-4 h-4 ${location === "/settings" ? "text-teal-600 dark:text-teal-405" : "text-muted-foreground"}`} />
                  <span className="text-xs font-semibold uppercase tracking-wider">Clinic Settings</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <div className="mt-4 flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-500/5 text-[10px] text-muted-foreground">
            <Sparkles className="w-3 h-3 text-teal-600 dark:text-teal-400 animate-pulse flex-shrink-0" />
            <span className="truncate">Scribe: Whisper V3 Pipeline</span>
          </div>
        </div>
      </SidebarContent>
    </Sidebar>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background overflow-hidden">
        <AppSidebar />
        <main className="flex-1 flex flex-col relative w-full max-w-full h-screen overflow-hidden bg-background">
          <motion.div 
            key={location}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            className="flex-1 overflow-auto p-6 md:p-10"
          >
            <div className="mx-auto max-w-5xl h-full flex flex-col">
              {children}
            </div>
          </motion.div>
        </main>
      </div>
    </SidebarProvider>
  );
}
