import { beforeEach } from "vitest";
import { setSchedulerForTests } from "@/lib/server/scheduler";
import { FakeScheduler } from "./fake-scheduler";

// Room creation schedules cleanup. Unit tests never start real timers or call QStash;
// a test that inspects the jobs installs its own FakeScheduler.
beforeEach(() => setSchedulerForTests(new FakeScheduler()));
