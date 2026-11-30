"use client";

import React from "react";
import ProblemWorkspace, { SubmitTargetProblem } from "@/components/ProblemWorkspace";

export type { SubmitTargetProblem };

export default function SubmitCodeModal({
  problem,
  onClose,
  onCompleted,
}: {
  problem: SubmitTargetProblem;
  onClose: () => void;
  onCompleted?: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm">
      <ProblemWorkspace
        problem={problem}
        mode="modal"
        onClose={onClose}
        onCompleted={onCompleted}
      />
    </div>
  );
}
