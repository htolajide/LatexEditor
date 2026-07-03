import os
import re
import shutil
import subprocess
from flask import Flask, render_template, jsonify, request, send_file

app = Flask(__name__)

PROJECTS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'projects')
OUTPUT_DIR = os.path.join(PROJECTS_DIR, '_output')

os.makedirs(PROJECTS_DIR, exist_ok=True)
os.makedirs(OUTPUT_DIR, exist_ok=True)

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/projects', methods=['GET'])
def list_projects():
    projects = []
    for item in os.listdir(PROJECTS_DIR):
        if os.path.isdir(os.path.join(PROJECTS_DIR, item)) and item != '_output':
            projects.append(item)
    return jsonify(sorted(projects))

@app.route('/api/tree/<project_name>', methods=['GET'])
def get_project_tree(project_name):
    project_path = os.path.join(PROJECTS_DIR, project_name)
    if not os.path.exists(project_path):
        return jsonify({"error": "Project not found"}), 404

    def build_tree(path):
        tree = []
        try:
            items = sorted(os.listdir(path))
        except PermissionError:
            return tree

        for item in items:
            if item == '_output': continue
            item_path = os.path.join(path, item)
            rel_path = os.path.relpath(item_path, project_path)
            
            node = {"name": item, "path": rel_path, "type": "folder" if os.path.isdir(item_path) else "file"}
            if os.path.isdir(item_path):
                node["children"] = build_tree(item_path)
            tree.append(node)
        return tree

    return jsonify(build_tree(project_path))

@app.route('/api/file/<path:filename>', methods=['GET'])
def get_file(filename):
    filepath = os.path.join(PROJECTS_DIR, filename)
    if not os.path.exists(filepath):
        return jsonify({'error': 'File not found'}), 404
    if not filename.endswith('.tex'):
        return jsonify({'error': 'Only .tex files can be opened'}), 400
    with open(filepath, 'r', encoding='utf-8') as f:
        return jsonify({'content': f.read()})

@app.route('/api/file/<path:filename>', methods=['POST'])
def save_file(filename):
    filepath = os.path.join(PROJECTS_DIR, filename)
    if not os.path.abspath(filepath).startswith(os.path.abspath(PROJECTS_DIR)):
        return jsonify({'error': 'Invalid path'}), 403
    content = request.json.get('content', '')
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    with open(filepath, 'w', encoding='utf-8') as f:
        f.write(content)
    return jsonify({'success': True})

# NEW: Serve files from project folder (for PDF preview)
@app.route('/api/project_file/<path:filename>', methods=['GET'])
def get_project_file(filename):
    filepath = os.path.join(PROJECTS_DIR, filename)
    if not os.path.abspath(filepath).startswith(os.path.abspath(PROJECTS_DIR)):
        return jsonify({'error': 'Invalid path'}), 403
    if not os.path.exists(filepath):
        return jsonify({'error': 'File not found'}), 404
    return send_file(filepath)

@app.route('/api/delete_file', methods=['POST'])
def delete_file():
    data = request.json
    filename = data.get('filename')
    if not filename: return jsonify({'error': 'No filename provided'}), 400
    filepath = os.path.join(PROJECTS_DIR, filename)
    if not os.path.abspath(filepath).startswith(os.path.abspath(PROJECTS_DIR)):
        return jsonify({'error': 'Invalid path'}), 403
    if not os.path.exists(filepath):
        return jsonify({'error': 'File not found'}), 404
    os.remove(filepath)
    return jsonify({'success': True})

@app.route('/api/delete_project', methods=['POST'])
def delete_project():
    data = request.json
    project_name = data.get('project_name')
    if not project_name: return jsonify({'error': 'No project name provided'}), 400
    project_dir = os.path.join(PROJECTS_DIR, project_name)
    if not os.path.abspath(project_dir).startswith(os.path.abspath(PROJECTS_DIR)):
        return jsonify({'error': 'Invalid path'}), 403
    if not os.path.exists(project_dir):
        return jsonify({'error': 'Project not found'}), 404
    shutil.rmtree(project_dir, ignore_errors=True)
    return jsonify({'success': True})

@app.route('/api/create_project', methods=['POST'])
def create_project():
    data = request.json
    project_name = re.sub(r'[^\w\-_]', '_', data.get('project_name', '').strip())
    if not project_name: return jsonify({'error': 'Project name cannot be empty'}), 400
    project_dir = os.path.join(PROJECTS_DIR, project_name)
    if os.path.exists(project_dir): return jsonify({'error': 'Project already exists'}), 400
    os.makedirs(project_dir, exist_ok=True)
    welcome_content = r"""\documentclass[12pt,a4paper]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\title{Welcome to Your New Project}
\author{Your Name}
\date{\today}
\begin{document}
\maketitle
\section{Introduction}
This is your new LaTeX project. Start editing here!
\end{document}"""
    with open(os.path.join(project_dir, 'welcome.tex'), 'w', encoding='utf-8') as f:
        f.write(welcome_content)
    return jsonify({'success': True, 'project_name': project_name})

@app.route('/api/upload_project', methods=['POST'])
def upload_project():
    if 'files[]' not in request.files: return jsonify({'error': 'No files uploaded'}), 400
    files = request.files.getlist('files[]')
    if not files or files[0].filename == '': return jsonify({'error': 'No selected files'}), 400
    first_file = files[0]
    file_path = first_file.filename
    if not file_path: return jsonify({'error': 'Invalid file path'}), 400
    project_name = file_path.split('/')[0].split('\\')[0]
    project_dir = os.path.join(PROJECTS_DIR, project_name)
    os.makedirs(project_dir, exist_ok=True)
    for file in files:
        if file.filename == '': continue
        rel_path = file.filename.replace('\\', '/')
        if '..' in rel_path: continue
        if rel_path.startswith(project_name + '/'): rel_path = rel_path[len(project_name) + 1:]
        if not rel_path: continue
        dest_path = os.path.join(project_dir, rel_path)
        os.makedirs(os.path.dirname(dest_path), exist_ok=True)
        file.save(dest_path)
    return jsonify({'success': True, 'project_name': project_name})

# Helper to clean LaTeX logs
def clean_latex_log(log_text):
    errors = []
    for line in log_text.split('\n'):
        if line.startswith('!'):
            errors.append(line.strip())
    if errors:
        return "Compilation Errors:\n" + "\n".join(errors[:5]) # Show first 5 errors
    return "Compilation failed. Check your code."

@app.route('/api/compile', methods=['POST'])
def compile_latex():
    filename = request.json.get('filename')
    if not filename: return jsonify({'error': 'No filename provided'}), 400
    filepath = os.path.join(PROJECTS_DIR, filename)
    if not os.path.exists(filepath): return jsonify({'error': 'File not found'}), 404
    
    project_dir = os.path.dirname(filepath)
    project_name = os.path.basename(project_dir)
    dest_dir = os.path.join(OUTPUT_DIR, project_name)
    
    if os.path.exists(dest_dir): shutil.rmtree(dest_dir, ignore_errors=True)
    os.makedirs(dest_dir, exist_ok=True)
    
    for item in os.listdir(project_dir):
        if item == '_output': continue
        s = os.path.join(project_dir, item)
        d = os.path.join(dest_dir, item)
        if os.path.isdir(s): shutil.copytree(s, d, ignore=lambda dir, contents: [c for c in contents if c == '_output'])
        else: shutil.copy2(s, d)
            
    log_output = []
    success = False
    tex_filename = os.path.basename(filepath)
    
    for run in range(1, 3):  
        try:
            result = subprocess.run(
                ['pdflatex', '-interaction=nonstopmode', '-halt-on-error', tex_filename],
                cwd=dest_dir, capture_output=True, text=True, timeout=120
            )
            log_output.append(result.stdout)
            if result.returncode == 0: success = True
        except subprocess.TimeoutExpired:
            log_output.append("Compilation timed out."); break
        except FileNotFoundError:
            log_output.append("Error: pdflatex not found."); break
        except Exception as e:
            log_output.append(f"Unexpected error: {str(e)}"); break
    
    pdf_filename = tex_filename.replace('.tex', '.pdf')
    pdf_path_in_output = os.path.join(dest_dir, pdf_filename)
    
    # NEW: Save PDF to project folder if successful
    pdf_url = None
    if os.path.exists(pdf_path_in_output):
        pdf_path_in_project = os.path.join(project_dir, pdf_filename)
        shutil.copy2(pdf_path_in_output, pdf_path_in_project)
        pdf_url = f'/api/project_file/{os.path.relpath(pdf_path_in_project, PROJECTS_DIR).replace(chr(92), "/")}'

    return jsonify({
        'success': success,
        'pdf_exists': os.path.exists(pdf_path_in_output),
        'log': clean_latex_log('\n'.join(log_output)) if not success else 'Compilation successful!',
        'pdf_url': pdf_url
    })

if __name__ == '__main__':
    print(f"LaTeX Editor running at http://localhost:5000")
    app.run(debug=True, port=5000)