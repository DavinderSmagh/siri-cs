"use strict";

(() => {
  const statusLabel = document.querySelector("#status");
  const refreshButton = document.querySelector("#refresh");

  function formatDate(value) {
    return value ? new Date(value).toLocaleString() : "—";
  }

  function renderTable(tableId, rows, columns, emptyMessage) {
    const body = document.querySelector(`#${tableId}`);
    body.replaceChildren();

    if (rows.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.className = "empty-cell";
      cell.colSpan = columns.length;
      cell.textContent = emptyMessage;
      row.append(cell);
      body.append(row);
      return;
    }

    for (const item of rows) {
      const row = document.createElement("tr");
      for (const column of columns) {
        const cell = document.createElement("td");
        cell.textContent = column(item);
        row.append(cell);
      }
      body.append(row);
    }
  }

  async function loadDashboard() {
    refreshButton.disabled = true;
    statusLabel.textContent = "Loading dashboard...";
    try {
      const response = await fetch("/admin/data", {
        headers: { Accept: "application/json" },
      });
      if (response.status === 401) {
        throw new Error("Admin sign-in failed. Reload the page to try again.");
      }
      if (response.status === 503) {
        throw new Error("Admin access is not configured. Set ADMIN_PASSWORD and restart.");
      }
      if (!response.ok) {
        throw new Error("The dashboard could not be loaded. Please try again.");
      }

      const data = await response.json();
      renderTable(
        "conversations",
        data.recent_conversations,
        [
          (item) => item.session_id,
          (item) => formatDate(item.started_at),
          (item) => formatDate(item.last_activity),
          (item) => String(item.message_count),
          (item) => item.last_message || "No messages",
        ],
        "No conversations yet."
      );
      renderTable(
        "unanswered",
        data.unanswered_questions,
        [
          (item) => formatDate(item.created_at),
          (item) => item.question,
        ],
        "No unresolved questions."
      );
      renderTable(
        "feedback",
        data.negative_feedback,
        [
          (item) => formatDate(item.created_at),
          (item) => item.session_id,
          (item) => item.content,
        ],
        "No thumbs-down feedback."
      );
      statusLabel.textContent = "Dashboard updated.";
    } catch (error) {
      statusLabel.textContent = error.message || "The dashboard could not be loaded.";
    } finally {
      refreshButton.disabled = false;
    }
  }

  refreshButton.addEventListener("click", loadDashboard);
  loadDashboard();
})();
