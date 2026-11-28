const state = {
  processes: [],
  lastResult: null,
};

let elements = {};

const PROCESS_COLORS = ['#38bdf8', '#22c55e', '#f59e0b', '#f472b6', '#a78bfa', '#fb7185', '#34d399', '#facc15'];

function initElements() {
  elements = {
    processForm: document.getElementById('process-form'),
    pid: document.getElementById('pid'),
    arrival: document.getElementById('arrival'),
    burst: document.getElementById('burst'),
    priority: document.getElementById('priority'),
    algorithm: document.getElementById('algorithm'),
    quantumField: document.getElementById('quantum-field'),
    quantum: document.getElementById('quantum'),
    runSimulation: document.getElementById('run-simulation'),
    resetProcesses: document.getElementById('reset-processes'),
    processTable: document.getElementById('process-table-body'),
    resultsTable: document.getElementById('results-table-body'),
    gantt: document.getElementById('gantt-chart'),
    message: document.getElementById('message'),
    averageWaiting: document.getElementById('avg-waiting'),
    averageTurnaround: document.getElementById('avg-turnaround'),
    cpuUtilization: document.getElementById('cpu-utilization'),
    totalTime: document.getElementById('total-time'),
  };
}

function showMessage(text, type = '') {
  if (!elements.message) return;
  elements.message.textContent = text;
  elements.message.className = `status-message ${type}`.trim();
}

function createCell(row, value) {
  const cell = document.createElement('td');
  cell.textContent = String(value);
  row.appendChild(cell);
  return cell;
}

function safeReplaceChildren(element, ...nodes) {
  if (!element) return;
  if (typeof element.replaceChildren === 'function') {
    element.replaceChildren(...nodes);
  } else {
    element.innerHTML = '';
    element.append(...nodes);
  }
}

function appendEmptyRow(tableBody, message, columnCount) {
  if (!tableBody) return;
  const row = document.createElement('tr');
  const cell = createCell(row, message);
  cell.colSpan = columnCount;
  cell.className = 'empty-state';
  safeReplaceChildren(tableBody, row);
}

function clearResults(message = 'Run a simulation to view process metrics.') {
  state.lastResult = null;
  if (elements.averageWaiting) elements.averageWaiting.textContent = '0.00';
  if (elements.averageTurnaround) elements.averageTurnaround.textContent = '0.00';
  if (elements.cpuUtilization) elements.cpuUtilization.textContent = '0%';
  if (elements.totalTime) elements.totalTime.textContent = '0';
  if (elements.gantt) {
    const emptyChart = document.createElement('div');
    emptyChart.className = 'empty-state';
    emptyChart.textContent = 'No simulation results yet.';
    safeReplaceChildren(elements.gantt, emptyChart);
  }
  if (elements.resultsTable) {
    appendEmptyRow(elements.resultsTable, message, 6);
  }
}

function parseProcessInput() {
  const pidVal = elements.pid ? elements.pid.value.trim() : '';
  const arrivalVal = elements.arrival ? elements.arrival.value.trim() : '';
  const burstVal = elements.burst ? elements.burst.value.trim() : '';
  const priorityVal = elements.priority ? elements.priority.value.trim() : '';

  const nextSeq = state.processes.length
    ? Math.max(...state.processes.map((item) => item.sequence ?? 0)) + 1
    : 0;
  const defaultPid = `P${nextSeq + 1}`;

  return {
    id: pidVal || defaultPid,
    arrival: arrivalVal === '' ? 0 : elements.arrival.valueAsNumber,
    burst: burstVal === '' ? NaN : elements.burst.valueAsNumber,
    priority: priorityVal === '' ? 0 : elements.priority.valueAsNumber,
  };
}

function validateProcess(process) {
  if (!process.id) {
    return 'Process ID is required.';
  }
  if (!Number.isFinite(process.arrival) || process.arrival < 0) {
    return 'Arrival time must be a valid number greater than or equal to 0.';
  }
  if (!Number.isFinite(process.burst) || process.burst <= 0) {
    return 'Burst time must be a valid number greater than 0.';
  }
  if (!Number.isFinite(process.priority) || process.priority < 0) {
    return 'Priority must be a valid number greater than or equal to 0.';
  }
  if (state.processes.some((item) => item.id.toLowerCase() === process.id.toLowerCase())) {
    return `Process ID "${process.id}" already exists.`;
  }
  return null;
}

function addProcess(event) {
  if (event && typeof event.preventDefault === 'function') {
    event.preventDefault();
  }
  const process = parseProcessInput();
  const error = validateProcess(process);
  if (error) {
    showMessage(error, 'error');
    return;
  }

  process.sequence = state.processes.length
    ? Math.max(...state.processes.map((item) => item.sequence ?? 0)) + 1
    : 0;
  state.processes.push(process);
  renderProcessTable();
  clearResults();
  showMessage(`Process ${process.id} added successfully.`, 'success');
  if (elements.processForm) elements.processForm.reset();
  if (elements.pid) elements.pid.focus();
}

function removeProcess(processId) {
  state.processes = state.processes.filter((process) => process.id !== processId);
  renderProcessTable();
  clearResults();
  showMessage(`Process ${processId} removed.`, 'success');
}

function renderProcessTable() {
  if (!elements.processTable) return;
  if (!state.processes.length) {
    appendEmptyRow(elements.processTable, 'No processes added yet.', 5);
    return;
  }

  const rows = state.processes.map((process) => {
    const row = document.createElement('tr');
    createCell(row, process.id);
    createCell(row, process.arrival);
    createCell(row, process.burst);
    createCell(row, process.priority);
    const actionCell = document.createElement('td');
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'remove-btn';
    removeButton.textContent = 'Remove';
    removeButton.setAttribute('aria-label', `Remove process ${process.id}`);
    removeButton.addEventListener('click', () => removeProcess(process.id));
    actionCell.appendChild(removeButton);
    row.appendChild(actionCell);
    return row;
  });

  safeReplaceChildren(elements.processTable, ...rows);
}

function sortByArrivalAndInputOrder(a, b) {
  return a.arrival - b.arrival || a.sequence - b.sequence;
}

function sortByReadyPriority(a, b, prioritySelector) {
  return prioritySelector(a) - prioritySelector(b)
    || a.arrival - b.arrival
    || a.sequence - b.sequence;
}

function makeProcessState(process) {
  return {
    ...process,
    remaining: process.burst,
    completionTime: null,
    firstCPUStart: null,
  };
}

function runNonPreemptive(processes, algorithm, segments, recordExecution) {
  const pending = [...processes];
  let currentTime = 0;

  while (pending.length) {
    const available = pending.filter((process) => process.arrival <= currentTime);
    if (!available.length) {
      const nextArrival = Math.min(...pending.map((process) => process.arrival));
      if (nextArrival > currentTime) {
        segments.push({ processId: null, start: currentTime, end: nextArrival });
      }
      currentTime = nextArrival;
      continue;
    }

    let process;
    if (algorithm === 'FCFS') {
      process = available.sort(sortByArrivalAndInputOrder)[0];
    } else if (algorithm === 'SJF') {
      process = available.sort((a, b) => sortByReadyPriority(a, b, (item) => item.burst))[0];
    } else {
      process = available.sort((a, b) => sortByReadyPriority(a, b, (item) => item.priority))[0];
    }

    pending.splice(pending.indexOf(process), 1);
    const start = currentTime;
    const end = start + process.burst;
    segments.push({ processId: process.id, start, end });
    recordExecution(process, start, end);
    process.completionTime = end;
    currentTime = end;
  }

  return currentTime;
}

function runRoundRobin(processes, quantum, segments, recordExecution) {
  const arrivals = [...processes].sort(sortByArrivalAndInputOrder);
  const readyQueue = [];
  let nextProcess = 0;
  let completed = 0;
  let currentTime = 0;

  while (completed < arrivals.length) {
    while (nextProcess < arrivals.length && arrivals[nextProcess].arrival <= currentTime) {
      readyQueue.push(arrivals[nextProcess]);
      nextProcess += 1;
    }

    if (!readyQueue.length) {
      const nextArrival = arrivals[nextProcess].arrival;
      if (nextArrival > currentTime) {
        segments.push({ processId: null, start: currentTime, end: nextArrival });
      }
      currentTime = nextArrival;
      continue;
    }

    const process = readyQueue.shift();
    const start = currentTime;
    const end = start + Math.min(process.remaining, quantum);
    segments.push({ processId: process.id, start, end });
    recordExecution(process, start, end);
    process.remaining -= end - start;
    currentTime = end;

    while (nextProcess < arrivals.length && arrivals[nextProcess].arrival <= currentTime) {
      readyQueue.push(arrivals[nextProcess]);
      nextProcess += 1;
    }

    if (process.remaining > 1e-9) {
      readyQueue.push(process);
    } else {
      process.remaining = 0;
      process.completionTime = currentTime;
      completed += 1;
    }
  }

  return currentTime;
}

function buildSchedule(inputProcesses, algorithm, quantum) {
  const processes = inputProcesses.map(makeProcessState);
  const segments = [];
  const recordExecution = (process, start) => {
    if (process.firstCPUStart === null) {
      process.firstCPUStart = start;
    }
  };

  const totalTime = algorithm === 'RR'
    ? runRoundRobin(processes, quantum, segments, recordExecution)
    : runNonPreemptive(processes, algorithm, segments, recordExecution);

  const results = processes.map((process) => {
    const turnaroundTime = process.completionTime - process.arrival;
    return {
      id: process.id,
      arrival: process.arrival,
      burst: process.burst,
      completionTime: process.completionTime,
      turnaroundTime,
      waitingTime: turnaroundTime - process.burst,
      responseTime: process.firstCPUStart - process.arrival,
      firstCPUStart: process.firstCPUStart,
    };
  });
  const totalBurst = results.reduce((sum, process) => sum + process.burst, 0);

  return {
    segments: segments.map((segment, index) => ({
      ...segment,
      color: segment.processId === null
        ? null
        : PROCESS_COLORS[processes.findIndex((process) => process.id === segment.processId) % PROCESS_COLORS.length],
      index,
    })),
    results,
    averageWaiting: results.reduce((sum, process) => sum + process.waitingTime, 0) / results.length,
    averageTurnaround: results.reduce((sum, process) => sum + process.turnaroundTime, 0) / results.length,
    cpuUtilization: totalTime ? (totalBurst / totalTime) * 100 : 0,
    totalTime,
  };
}

function renderGanttChart(result) {
  if (!elements.gantt) return;
  const row = document.createElement('div');
  row.className = 'gantt-row';
  const totalTime = Math.max(result.totalTime, 1);
  const fmt = (t) => (Number.isInteger(t) ? String(t) : t.toFixed(2));

  result.segments.forEach((segment) => {
    const width = ((segment.end - segment.start) / totalTime) * 100;
    const block = document.createElement('div');
    block.className = `gantt-segment${segment.processId === null ? ' idle-segment' : ''}`;
    block.style.width = `${width}%`;
    if (segment.color) {
      block.style.backgroundColor = segment.color;
    }
    const label = segment.processId ?? 'Idle';
    block.title = `${label}: ${segment.start} - ${segment.end}`;

    const processLabel = document.createElement('span');
    processLabel.textContent = label;
    const timeLabel = document.createElement('span');
    timeLabel.className = 'segment-range';
    timeLabel.textContent = `[${fmt(segment.start)}, ${fmt(segment.end)}]`;
    block.append(processLabel, timeLabel);
    row.appendChild(block);
  });

  safeReplaceChildren(elements.gantt, row);
}

function renderResults(result) {
  renderGanttChart(result);
  if (elements.averageWaiting) elements.averageWaiting.textContent = result.averageWaiting.toFixed(2);
  if (elements.averageTurnaround) elements.averageTurnaround.textContent = result.averageTurnaround.toFixed(2);
  const utilStr = Number.isInteger(result.cpuUtilization)
    ? `${result.cpuUtilization}%`
    : `${result.cpuUtilization.toFixed(2)}%`;
  if (elements.cpuUtilization) elements.cpuUtilization.textContent = utilStr;
  if (elements.totalTime) {
    elements.totalTime.textContent = Number.isInteger(result.totalTime)
      ? String(result.totalTime)
      : result.totalTime.toFixed(2);
  }

  if (elements.resultsTable) {
    const fmt = (t) => (Number.isInteger(t) ? String(t) : t.toFixed(2));
    const rows = result.results.map((process) => {
      const row = document.createElement('tr');
      createCell(row, process.id);
      createCell(row, fmt(process.firstCPUStart));
      createCell(row, fmt(process.completionTime));
      createCell(row, process.turnaroundTime.toFixed(2));
      createCell(row, process.waitingTime.toFixed(2));
      createCell(row, process.responseTime.toFixed(2));
      return row;
    });
    safeReplaceChildren(elements.resultsTable, ...rows);
  }
}

function setQuantumVisibility() {
  if (elements.quantumField && elements.algorithm) {
    elements.quantumField.classList.toggle('hidden', elements.algorithm.value !== 'RR');
  }
}

function runSimulation(event) {
  if (event && typeof event.preventDefault === 'function') {
    event.preventDefault();
  }

  // If no processes added yet, but user filled form inputs, auto-add
  if (!state.processes.length && elements.burst && elements.burst.value.trim() !== '') {
    const process = parseProcessInput();
    const error = validateProcess(process);
    if (!error) {
      process.sequence = 0;
      state.processes.push(process);
      renderProcessTable();
      if (elements.processForm) elements.processForm.reset();
    }
  }

  if (!state.processes.length) {
    showMessage('Add at least one process before running the simulation.', 'error');
    return;
  }

  const algorithm = elements.algorithm ? elements.algorithm.value : 'FCFS';
  const quantum = elements.quantum ? elements.quantum.valueAsNumber : 2;
  if (algorithm === 'RR' && (!Number.isFinite(quantum) || quantum <= 0)) {
    showMessage('Round Robin requires a valid time quantum greater than 0.', 'error');
    return;
  }

  const result = buildSchedule(state.processes, algorithm, quantum);
  state.lastResult = result;
  renderResults(result);
  showMessage(`${algorithm === 'RR' ? 'Round Robin' : algorithm} simulation completed successfully.`, 'success');
}

function resetSimulation() {
  state.processes = [];
  if (elements.processForm) elements.processForm.reset();
  renderProcessTable();
  clearResults();
  showMessage('All processes and results have been reset.', 'success');
}

function init() {
  initElements();

  if (elements.processForm) {
    elements.processForm.addEventListener('submit', addProcess);
  }
  if (elements.algorithm) {
    elements.algorithm.addEventListener('change', () => {
      setQuantumVisibility();
      if (state.lastResult) {
        clearResults('Run simulation to calculate results for the selected algorithm.');
        showMessage('Algorithm changed. Run the simulation to update results.');
      }
    });
  }
  if (elements.quantum) {
    elements.quantum.addEventListener('input', () => {
      if (state.lastResult) {
        clearResults('Run simulation to calculate results for the current time quantum.');
        showMessage('Time quantum changed. Run the simulation to update results.');
      }
    });
    elements.quantum.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runSimulation();
      }
    });
  }
  if (elements.runSimulation) {
    elements.runSimulation.addEventListener('click', runSimulation);
  }
  if (elements.resetProcesses) {
    elements.resetProcesses.addEventListener('click', resetSimulation);
  }

  setQuantumVisibility();
  renderProcessTable();
  clearResults();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
