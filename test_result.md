#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================

user_problem_statement: |
  CliniQ - Speaker Diarization & Voice Profiling Upgrade. Add real-time speaker
  diarization and unsupervised voice profiling so the app automatically detects
  when a new person (Speaker 3, 4, ...) joins an ongoing doctor-patient
  conversation and adds them as a new speaker in the chat transcript. Must
  support any regional language.

backend:
  - task: "Create/list/get/end session endpoints"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: true
        agent: "main"
        comment: "Verified via curl: POST /api/sessions, GET /api/sessions, GET /api/sessions/{id}, POST /api/sessions/{id}/end all return correctly."

  - task: "Chunk upload with diarization + transcription"
    implemented: true
    working: true
    file: "backend/server.py + services/{audio_utils,speaker_engine,transcription}.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: true
        agent: "main"
        comment: "Verified: 2 distinct speakers via espeak generate sp_1=Doctor and sp_2=Patient. Same speaker re-uploaded returns sim=1.0 and re-identified as sp_1. Transcription via Whisper works and returns language."

  - task: "Speaker rename endpoint"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: true
        agent: "main"
        comment: "PATCH /api/sessions/{sid}/speakers/{spid} updates label; report reflects new label."

  - task: "Report generation with timeline + grouped transcript + languages"
    implemented: true
    working: true
    file: "backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: true
        agent: "main"
        comment: "POST /api/sessions/{sid}/report returns speakers, timeline of speaker_joined events, grouped_transcript by speaker, languages_detected map."

frontend:
  - task: "Home page with Start New Consultation dialog"
    implemented: true
    working: "NA"
    file: "frontend/src/pages/Home.jsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Landing renders. Dialog opens; on submit creates session and navigates to /sessions/{id}/live."

  - task: "Live session: recorder + N-speaker transcript stream + roster + rename"
    implemented: true
    working: "NA"
    file: "frontend/src/pages/LiveSession.jsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Chunked recorder posts to /api/sessions/{id}/chunk every ~4s. Live bubbles appear color-coded per speaker. New speaker toast. Rename via SpeakerRoster."

  - task: "Sessions list + Session detail with Generate Report"
    implemented: true
    working: "NA"
    file: "frontend/src/pages/Sessions.jsx, SessionDetail.jsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: "Lists sessions with counts. Detail shows full transcript + report panel with timeline & language badges & grouped bubbles."

metadata:
  created_by: "main_agent"
  version: "1.0"
  test_sequence: 0
  run_ui: true

test_plan:
  current_focus:
    - "Chunk upload with diarization + transcription"
    - "Report generation with timeline + grouped transcript + languages"
    - "Home page with Start New Consultation dialog"
    - "Live session: recorder + N-speaker transcript stream + roster + rename"
  stuck_tasks: []
  test_all: true
  test_priority: "high_first"

agent_communication:
  - agent: "main"
    message: |
      Full backend + frontend built. Backend uses Resemblyzer (256-d embeddings,
      cosine threshold 0.72) + OpenAI Whisper (multilang). Please test backend
      thoroughly (all endpoints + at least 2-distinct-voice scenario using
      generated audio) and frontend flow (create session, verify live page loads,
      rename speaker, generate report). Mic recording itself cannot be exercised
      from headless browser, so the frontend "chunk POST" behavior can be tested
      by calling the backend endpoint directly against a session created via UI.