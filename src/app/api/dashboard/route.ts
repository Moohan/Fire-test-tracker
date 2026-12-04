import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  getTestingWindow,
  getPreviousTestingWindow,
  TestingWindow,
} from "@/lib/testing-windows";
import { Frequency } from "@/types/equipment";
import { matchesRequirement, satisfiesRequirement } from "@/lib/named-tests";
import {
  differenceInWeeks,
  differenceInMonths,
  differenceInQuarters,
  differenceInYears,
  startOfYear,
} from "date-fns";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const yearStart = startOfYear(now);

  // ⚡ Optimization: Pre-calculate testing windows for standard frequencies outside the main loop
  const frequencies: Frequency[] = ["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"];
  const windowCache = Object.fromEntries(
    frequencies.map((f) => [
      f,
      {
        current: getTestingWindow(f, now),
        previous: getPreviousTestingWindow(f, now),
      },
    ])
  ) as Record<Frequency, { current: TestingWindow; previous: TestingWindow }>;

  const equipment = await prisma.equipment.findMany({
    where: {
      OR: [{ removedAt: null }, { removedAt: { gte: yearStart } }],
    },
    include: {
      requirements: true,
      testLogs: {
        orderBy: { timestamp: "desc" },
        include: {
          user: {
            select: {
              username: true,
              fullName: true,
              role: true,
            },
          },
        },
      },
    },
  });

  const dashboardData = equipment.map((item) => {
    // If equipment is removed, it doesn't need compliance checking
    if (item.removedAt) {
      return {
        ...item,
        compliance: [],
      };
    }

    // ⚡ Optimization: Pre-process logs once per equipment
    const processedLogs = item.testLogs.map(log => ({
      ...log,
      timestamp: log.timestamp instanceof Date ? log.timestamp : new Date(log.timestamp)
    }));

    // ⚡ Optimization: Pre-calculate logs in windows for each frequency ONCE per equipment
    const logsByFrequency = Object.fromEntries(
      frequencies.map(f => {
        const windows = windowCache[f];
        return [f, {
          current: processedLogs.filter(log => log.timestamp >= windows.current.start && log.timestamp <= windows.current.end),
          previous: processedLogs.filter(log => log.timestamp >= windows.previous.start && log.timestamp <= windows.previous.end)
        }];
      })
    );

    const compliance = item.requirements.map((req) => {
      const freq = req.frequency as Frequency;

      // ⚡ Address Review: Guard against unsupported frequencies
      let windows = windowCache[freq];
      let logsInCurrent, logsInPrev;

      if (!windows) {
        // Fallback for unexpected frequency types to avoid runtime crash
        const current = getTestingWindow(freq, now);
        const previous = getPreviousTestingWindow(freq, now);
        windows = { current, previous };
        logsInCurrent = processedLogs.filter(log => log.timestamp >= current.start && log.timestamp <= current.end);
        logsInPrev = processedLogs.filter(log => log.timestamp >= previous.start && log.timestamp <= previous.end);
      } else {
        logsInCurrent = logsByFrequency[freq].current;
        logsInPrev = logsByFrequency[freq].previous;
      }

      const relevantCurrent = logsInCurrent.filter((log) => matchesRequirement(req, log));
      const hasFailInCurrent = relevantCurrent.some((log) => log.result === "FAIL");
      const currentSatisfied = req.testKey
        ? !!relevantCurrent[0] && satisfiesRequirement(req, relevantCurrent[0])
        : relevantCurrent.some((log) => satisfiesRequirement(req, log));
      const relevantPrevious = logsInPrev.filter((log) => matchesRequirement(req, log));
      const prevSatisfied = req.testKey
        ? !!relevantPrevious[0] && satisfiesRequirement(req, relevantPrevious[0])
        : relevantPrevious.some((log) => satisfiesRequirement(req, log));

      let status: "PASSED" | "FAILED" | "OVERDUE" | "OUTSTANDING";

      if (item.status === "OFF_RUN") {
        status = "FAILED";
      } else if (currentSatisfied) {
        status = "PASSED";
      } else if (hasFailInCurrent) {
        status = "FAILED";
      } else if (!prevSatisfied) {
        status = "OVERDUE";
      } else {
        status = "OUTSTANDING";
      }

      // Find the most recent relevant test log (regardless of window) using pre-filtered lists
      const relevantLogs = processedLogs.filter((log) => matchesRequirement(req, log));
      const lastTest = relevantLogs[0] || null;
      let overdueLabel = null;

      if (status === "OVERDUE" && lastTest) {
        const lastDate = lastTest.timestamp;
        let diff = 0;
        let unit = "";

        switch (freq) {
          case "WEEKLY":
            diff = differenceInWeeks(now, lastDate);
            unit = diff === 1 ? "week" : "weeks";
            break;
          case "MONTHLY":
            diff = differenceInMonths(now, lastDate);
            unit = diff === 1 ? "month" : "months";
            break;
          case "QUARTERLY":
            diff = differenceInQuarters(now, lastDate);
            unit = diff === 1 ? "quarter" : "quarters";
            break;
          case "ANNUAL":
            diff = differenceInYears(now, lastDate);
            unit = diff === 1 ? "year" : "years";
            break;
          default:
            // Optional: handle other frequencies if they exist but don't have diff logic here
            break;
        }

        if (diff > 0) {
          overdueLabel = `last test ${diff} ${unit} ago`;
        } else {
          overdueLabel = "last test < 1 unit ago";
        }
      } else if (status === "OVERDUE" && !lastTest) {
        overdueLabel = "never tested";
      }

      return {
        id: req.id,
        name: req.name,
        testKey: req.testKey,
        frequency: freq,
        type: req.type,
        status,
        satisfied: currentSatisfied && item.status !== "OFF_RUN",
        hasFail: hasFailInCurrent,
        windowId: windows.current.id,
        lastTest:
          lastTest && (status === "PASSED" || status === "FAILED")
            ? {
                timestamp: lastTest?.timestamp,
                user: lastTest?.user,
                result: lastTest?.result,
              }
            : null,
        overdueLabel,
      };
    });

    return {
      ...item,
      compliance,
    };
  });

  return NextResponse.json(dashboardData);
}
