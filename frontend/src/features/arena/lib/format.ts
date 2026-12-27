import type { Difficulty, Language, Verdict } from './types'

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const secs = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (days > 0) return `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}`
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export const LANGUAGE_META: Record<Language, { label: string; monaco: string; starter: string }> = {
  CPP: {
    label: 'C++17',
    monaco: 'cpp',
    starter: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    return 0;
}
`,
  },
  PYTHON: {
    label: 'Python 3',
    monaco: 'python',
    starter: `import sys

def solve() -> None:
    data = sys.stdin.read().split()
    if not data:
        return

if __name__ == "__main__":
    solve()
`,
  },
  JAVA: {
    label: 'Java',
    monaco: 'java',
    starter: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        // Write your solution here
    }
}
`,
  },
  JAVASCRIPT: {
    label: 'Node.js',
    monaco: 'javascript',
    starter: `'use strict';

const fs = require('fs');
const input = fs.readFileSync(0, 'utf8').trim();
`,
  },
}

export const VERDICT_META: Record<Verdict, { short: string; label: string; tone: string }> = {
  ACCEPTED: { short: 'AC', label: 'Accepted', tone: 'a-pill-green' },
  WRONG_ANSWER: { short: 'WA', label: 'Wrong Answer', tone: 'a-pill-red' },
  TIME_LIMIT_EXCEEDED: { short: 'TLE', label: 'Time Limit', tone: 'a-pill-amber' },
  MEMORY_LIMIT_EXCEEDED: { short: 'MLE', label: 'Memory Limit', tone: 'a-pill-orange' },
  RUNTIME_ERROR: { short: 'RE', label: 'Runtime Error', tone: 'a-pill-orange' },
  COMPILATION_ERROR: { short: 'CE', label: 'Compile Error', tone: 'a-pill-zinc' },
}

export const DIFFICULTY_META: Record<Difficulty, { label: string; tone: string }> = {
  EASY: { label: 'Easy', tone: 'a-pill-green' },
  MEDIUM: { label: 'Medium', tone: 'a-pill-amber' },
  HARD: { label: 'Hard', tone: 'a-pill-red' },
}
