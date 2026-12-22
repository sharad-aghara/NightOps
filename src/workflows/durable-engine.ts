import fs from 'node:fs';
import path from 'node:path';

export interface WorkflowState {
    runId: string;
    stage: 'DETECT' | 'INVESTIGATE' | 'REPRODUCE' | 'REPAIR' | 'VERIFY' | 'REPORT';
    status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'RECOVERED';
    data: Record<string, any>;
    updatedAt: string;
}

export class DurableWorkflowEngine {
    private stateFilePath: string;

    constructor(stateFilePath: string = './workflow-checkpoint.json') {
        this.stateFilePath = stateFilePath;
    }

    saveState(state: WorkflowState) {
        state.updatedAt = new Date().toISOString();
        fs.writeFileSync(this.stateFilePath, JSON.stringify(state, null, 2));
        console.log(`[DurableWorkflowEngine] Checkpointed state at stage ${state.stage} (${state.status}) to ${this.stateFilePath}`);
    }

    loadState(): WorkflowState | null {
        if (fs.existsSync(this.stateFilePath)) {
            const raw = fs.readFileSync(this.stateFilePath, 'utf-8');
            return JSON.parse(raw);
        }
        return null;
    }

    async executeWorkflow(runId: string): Promise<WorkflowState> {
        let state = this.loadState();
        if (!state || state.runId !== runId) {
            state = {
                runId,
                stage: 'DETECT',
                status: 'IN_PROGRESS',
                data: {},
                updatedAt: new Date().toISOString()
            };
        }

        console.log(`[DurableWorkflowEngine] Resuming or starting workflow ${runId} at stage ${state.stage}`);

        // Stage 1: DETECT
        if (state.stage === 'DETECT' && state.status !== 'COMPLETED') {
            state.stage = 'DETECT';
            state.status = 'COMPLETED';
            state.data.detectTime = new Date().toISOString();
            this.saveState(state);
        }

        // Stage 2: INVESTIGATE
        if (state.stage === 'INVESTIGATE' || state.status === 'COMPLETED' && state.stage === 'DETECT') {
            state.stage = 'INVESTIGATE';
            state.status = 'COMPLETED';
            state.data.investigateTime = new Date().toISOString();
            this.saveState(state);
        }

        // Stage 3: REPRODUCE
        if (state.stage === 'REPRODUCE' || state.status === 'COMPLETED' && state.stage === 'INVESTIGATE') {
            state.stage = 'REPRODUCE';
            state.status = 'COMPLETED';
            state.data.reproduceTime = new Date().toISOString();
            this.saveState(state);
        }

        // Stage 4: REPAIR
        if (state.stage === 'REPAIR' || state.status === 'COMPLETED' && state.stage === 'REPRODUCE') {
            state.stage = 'REPAIR';
            state.status = 'COMPLETED';
            state.data.repairTime = new Date().toISOString();
            this.saveState(state);
        }

        // Stage 5: VERIFY
        if (state.stage === 'VERIFY' || state.status === 'COMPLETED' && state.stage === 'REPAIR') {
            state.stage = 'VERIFY';
            state.status = 'COMPLETED';
            state.data.verifyTime = new Date().toISOString();
            this.saveState(state);
        }

        // Stage 6: REPORT
        if (state.stage === 'REPORT' || state.status === 'COMPLETED' && state.stage === 'VERIFY') {
            state.stage = 'REPORT';
            state.status = 'COMPLETED';
            state.data.reportTime = new Date().toISOString();
            this.saveState(state);
        }

        return state;
    }
}
