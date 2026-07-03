let currentFile = null;
let editor;

document.addEventListener('DOMContentLoaded', () => {
    // Initialize CodeMirror
    editor = CodeMirror.fromTextArea(document.getElementById("editor-code"), {
        mode: "stex", theme: "dracula", lineNumbers: true, indentUnit: 4, tabSize: 4, lineWrapping: true, matchBrackets: true
    });

    // Initialize Split.js for slidable panes
    Split(['#pane1', '#pane2', '#pane3'], {
        sizes: [15, 55, 30],
        minSize: [150, 200, 200],
        gutterSize: 6,
        cursor: 'col-resize'
    });

    // Event Listeners
    document.getElementById('newProjectBtn').addEventListener('click', () => document.getElementById('newProjectModal').style.display = 'flex');
    document.querySelector('.close-modal').addEventListener('click', () => document.getElementById('newProjectModal').style.display = 'none');
    document.getElementById('confirmNewProject').addEventListener('click', createNewProject);
    document.getElementById('uploadProjectBtn').addEventListener('click', () => document.getElementById('folderUploadInput').click());
    document.getElementById('folderUploadInput').addEventListener('change', uploadProject);
    
    document.getElementById('saveBtn').addEventListener('click', saveFile);
    document.getElementById('compileBtn').addEventListener('click', compileFile);
    document.getElementById('downloadBtn').addEventListener('click', () => { if(currentFile) window.location.href = `/api/project_file/${currentFile.replace('.tex', '.pdf')}`; });
    document.getElementById('clearOutputBtn').addEventListener('click', () => { document.getElementById('outputLog').textContent = 'Ready.'; showLogView(); });

    // View Toggle Buttons
    document.getElementById('viewLogBtn').addEventListener('click', showLogView);
    document.getElementById('viewPdfBtn').addEventListener('click', showPdfView);

    editor.on("keydown", (cm, event) => { if (event.ctrlKey && event.key === 's') { event.preventDefault(); saveFile(); } });

    loadProjects();
});

function showLogView() {
    document.getElementById('logView').style.display = 'block';
    document.getElementById('pdfView').style.display = 'none';
    document.getElementById('viewLogBtn').classList.add('active-view');
    document.getElementById('viewPdfBtn').classList.remove('active-view');
}

function showPdfView() {
    document.getElementById('logView').style.display = 'none';
    document.getElementById('pdfView').style.display = 'block';
    document.getElementById('viewPdfBtn').classList.add('active-view');
    document.getElementById('viewLogBtn').classList.remove('active-view');
}

async function loadProjects() {
    const list = document.getElementById('projectList');
    list.innerHTML = '<div style="padding:10px; color:#888; font-size:12px;">Loading...</div>';
    try {
        const res = await fetch('/api/projects');
        const projects = await res.json();
        list.innerHTML = '';
        if (projects.length === 0) { list.innerHTML = '<div style="padding:15px; color:#888; font-size:12px;">No projects. Click + to create.</div>'; return; }
        projects.forEach(proj => {
            const header = document.createElement('div');
            header.className = 'project-header';
            const nameSpan = document.createElement('span');
            nameSpan.innerHTML = `<i class="fas fa-chevron-right"></i> <i class="fas fa-folder"></i> ${proj}`;
            nameSpan.style.flex = '1';
            header.appendChild(nameSpan);
            const deleteBtn = document.createElement('button');
            deleteBtn.innerHTML = '<i class="fas fa-trash"></i>';
            deleteBtn.className = 'delete-btn';
            deleteBtn.onclick = (e) => { e.stopPropagation(); if(confirm(`Delete "${proj}"?`)) { fetch('/api/delete_project', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_name: proj }) }).then(r => r.json()).then(d => { if(d.success) loadProjects(); }); } };
            header.appendChild(deleteBtn);
            const treeContainer = document.createElement('div');
            treeContainer.className = 'tree-content';
            nameSpan.addEventListener('click', () => {
                const isExpanded = header.classList.toggle('expanded');
                treeContainer.style.display = isExpanded ? 'block' : 'none';
                if (isExpanded && treeContainer.children.length === 0) loadTree(proj, treeContainer);
            });
            list.appendChild(header); list.appendChild(treeContainer);
        });
    } catch (e) { console.error(e); }
}

async function loadTree(projectName, container) {
    try {
        const res = await fetch(`/api/tree/${projectName}`);
        const treeData = await res.json();
        container.innerHTML = '';
        const ul = document.createElement('ul');
        renderTreeNodes(treeData, ul, projectName);
        container.appendChild(ul);
    } catch (e) { container.innerHTML = '<li style="color:red">Error</li>'; }
}

function renderTreeNodes(nodes, parentUl, projectName) {
    nodes.forEach(node => {
        const li = document.createElement('li');
        let iconClass = 'fa-file';
        if (node.type === 'folder') iconClass = 'fa-folder';
        else if (node.name.endsWith('.tex')) iconClass = 'fa-file-code';
        
        const nameSpan = document.createElement('span');
        nameSpan.innerHTML = `<i class="fas ${iconClass}"></i> ${node.name}`;
        nameSpan.style.flex = '1';
        li.appendChild(nameSpan);

        if (node.type === 'folder') {
            li.classList.add('folder-header'); // Add class for sticky CSS
            li.style.fontWeight = 'bold'; 
            li.style.color = '#fff';
            
            // Create a separate UL for children (sibling to the LI, not inside it)
            const subUl = document.createElement('ul');
            subUl.classList.add('folder-children');
            subUl.style.display = 'none';
            
            nameSpan.addEventListener('click', (e) => {
                e.stopPropagation();
                const isHidden = subUl.style.display === 'none';
                subUl.style.display = isHidden ? 'block' : 'none';
                nameSpan.querySelector('i').className = `fas ${isHidden ? 'fa-folder-open' : 'fa-folder'}`;
            });
            
            if (node.children) renderTreeNodes(node.children, subUl, projectName);
            
            // Append header and children separately to parent
            parentUl.appendChild(li);
            parentUl.appendChild(subUl);
            return; // Stop here so we don't append 'li' again at the bottom
        } else {
            // File click logic
            nameSpan.addEventListener('click', (e) => {
                e.stopPropagation();
                document.querySelectorAll('.tree-content li').forEach(el => el.classList.remove('active'));
                li.classList.add('active');
                loadFile(`${projectName}/${node.path}`);
            });
            
            // Delete button for files
            if (!node.name.endsWith('.pdf')) {
                const deleteBtn = document.createElement('button');
                deleteBtn.innerHTML = '<i class="fas fa-trash"></i>';
                deleteBtn.className = 'delete-btn';
                deleteBtn.title = 'Delete file';
                deleteBtn.onclick = (e) => {
                    e.stopPropagation();
                    if(confirm(`Delete ${node.name}?`)) {
                        fetch('/api/delete_file', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ filename: `${projectName}/${node.path}` })
                        }).then(r => r.json()).then(d => {
                            if(d.success) {
                                const treeContainer = li.closest('.tree-content');
                                treeContainer.previousElementSibling.click(); 
                                if(currentFile === `${projectName}/${node.path}`) {
                                    editor.setValue('');
                                    currentFile = null;
                                    document.getElementById('currentFile').innerHTML = '<i class="fas fa-file-code"></i> No file selected';
                                }
                            } else { alert(data.error); }
                        });
                    }
                };
                li.appendChild(deleteBtn);
            }
        }
        parentUl.appendChild(li);
    });
}

async function loadFile(filepath) {
    try {
        const res = await fetch(`/api/file/${filepath}`);
        const data = await res.json();
        if (data.error) { showNotification(data.error, 'Error', 'error'); return; }
        currentFile = filepath;
        editor.setValue(data.content);
        editor.clearHistory();
        document.getElementById('currentFile').innerHTML = `<i class="fas fa-file-code"></i> ${filepath}`;
        document.getElementById('saveBtn').disabled = false;
        document.getElementById('compileBtn').disabled = false;
        document.getElementById('downloadBtn').disabled = true;
        document.getElementById('outputLog').textContent = `Loaded: ${filepath}`;
        showLogView();
    } catch (e) { alert('Failed to load file'); }
}

async function saveFile() {
    if (!currentFile) return;
    try {
        const res = await fetch(`/api/file/${currentFile}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: editor.getValue() }) });
        const data = await res.json();
        if (data.success) { const btn = document.getElementById('saveBtn'); btn.innerHTML = '<i class="fas fa-check"></i> Saved'; setTimeout(() => btn.innerHTML = '<i class="fas fa-save"></i> Save', 2000); }
    } catch (e) { alert('Save failed'); }
}

async function createNewProject() {
    const name = document.getElementById('newProjectName').value.trim();
    if (!name) { showNotification('Enter a name', 'Warning', 'warning'); return; }
    try {
        const res = await fetch('/api/create_project', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_name: name }) });
        const data = await res.json();
        if (data.success) { document.getElementById('newProjectModal').style.display = 'none'; document.getElementById('newProjectName').value = ''; showNotification(`Project "${name}" created`, 'Success', 'success'); loadProjects(); setTimeout(() => { const headers = document.querySelectorAll('.project-header'); headers.forEach(h => { if(h.textContent.includes(name)) h.querySelector('span').click(); }); }, 500); } else { showNotification(data.error, 'Error', 'error'); }
    } catch (e) { console.error(e); }
}

async function uploadProject() {
    const files = document.getElementById('folderUploadInput').files;
    if (files.length === 0) return;
    const formData = new FormData();
    for (let i = 0; i < files.length; i++) formData.append('files[]', files[i]);
    document.getElementById('outputLog').textContent = 'Uploading...';
    try {
        const res = await fetch('/api/upload_project', { method: 'POST', body: formData });
        const data = await res.json();
        if (data.success) { showNotification(`Uploaded "${data.project_name}"`, 'Success', 'success'); loadProjects(); setTimeout(() => { const headers = document.querySelectorAll('.project-header'); headers.forEach(h => { if(h.textContent.includes(data.project_name)) h.querySelector('span').click(); }); }, 500); } else { showNotification(data.error, 'Error', 'error'); }
    } catch (e) { console.error(e); } finally { document.getElementById('folderUploadInput').value = ''; }
}

async function compileFile() {
    if (!currentFile) return;
    await saveFile();
    const btn = document.getElementById('compileBtn');
    btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Compiling...';
    document.getElementById('outputLog').textContent = 'Compiling...';
    showLogView();
    
    try {
        const res = await fetch('/api/compile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: currentFile }) });
        const data = await res.json();
        
        if (data.success && data.pdf_exists) {
            document.getElementById('outputLog').textContent = data.log; // "Compilation successful!"
            document.getElementById('downloadBtn').disabled = false;
            // Show PDF automatically
            document.getElementById('pdfFrame').src = data.pdf_url + '#toolbar=0&navpanes=0&scrollbar=1';
            showPdfView();
            showNotification('Compilation successful!', 'Success', 'success');
        } else {
            // Show clean error message
            document.getElementById('outputLog').textContent = data.log;
            showNotification('Compilation failed. Check output pane.', 'Error', 'error');
        }
    } catch (e) { document.getElementById('outputLog').textContent = 'Error: ' + e.message; } 
    finally { btn.disabled = false; btn.innerHTML = '<i class="fas fa-play"></i> Compile'; }
}

// Notification System
function showNotification(message, title = 'Notification', type = 'info') {
    const modal = document.getElementById('notificationModal');
    document.getElementById('notificationTitle').textContent = title;
    document.getElementById('notificationMessage').textContent = message;
    modal.style.display = 'flex';
}
function closeNotification() { document.getElementById('notificationModal').style.display = 'none'; }
window.onclick = function(event) { if (event.target === document.getElementById('notificationModal')) closeNotification(); }